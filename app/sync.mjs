import {copy, equal, mergeStates, migrate, parseJSON} from "./data.mjs";

const CONFIG = "suivi-muscu-v2:sync-config";
const SESSION = "suivi-muscu-v2:sync-session";
const META = "suivi-muscu-v2:sync-meta";
export const syncPayload = (state) => {
  const snapshot = copy(state);
  delete snapshot.active;
  return snapshot;
};

export function normalizeEndpoint(value) {
  const url = new URL(value.trim());
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Indiquez l’origine HTTPS du projet Supabase.");
  }
  return url.origin;
}

function publicKey(value) {
  if (/^sb_publishable_[a-z\d_-]+$/i.test(value)) return value;
  try {
    const payload = JSON.parse(atob(value.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
    if (payload.role === "anon" && value.split(".").length === 3) return value;
  } catch {}
  throw new Error("Utilisez la clé publique publishable ou anon du projet.");
}

export class SyncClient {
  constructor(storage, read, apply, notify, fetcher = globalThis.fetch.bind(globalThis)) {
    this.storage = storage;
    this.read = read;
    this.apply = apply;
    this.notify = notify;
    this.fetcher = fetcher;
    this.readSettings();
  }

  readSettings() {
    this.config = parseJSON(this.storage.getItem(CONFIG) ?? "null");
    this.session = parseJSON(this.storage.getItem(SESSION) ?? "null");
    this.meta = parseJSON(this.storage.getItem(META) ?? "null");
  }

  configure(url, key) {
    if (this.session) throw new Error("Déconnectez le compte avant de changer de projet.");
    const config = {url:normalizeEndpoint(url), key:publicKey(key.trim())};
    this.storage.setItem(CONFIG, JSON.stringify(config));
    this.config = config;
  }

  async request(path, {body, method = "GET", token, prefer} = {}) {
    if (!this.config) throw new Error("Configurez le projet Supabase.");
    const response = await this.fetcher(this.config.url + path, {
      method, headers:{
        apikey:this.config.key,
        ...(token ? {Authorization:"Bearer " + token} : {}),
        ...(body ? {"Content-Type":"application/json"} : {}),
        ...(prefer ? {Prefer:prefer} : {}),
      },
      body:body ? JSON.stringify(body) : undefined,
      cache:"no-store",
      signal:AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const error = new Error("Supabase · HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    const raw = await response.text();
    return raw ? parseJSON(raw) : null;
  }

  async sendCode(email) {
    await this.request("/auth/v1/otp", {method:"POST", body:{email, create_user:true}});
  }

  async verify(email, token) {
    const session = await this.request("/auth/v1/verify", {method:"POST", body:{type:"email", email, token}});
    const owner = session.user?.id;
    if (!owner || !session.access_token) throw new Error("Session Supabase incomplète.");
    if (this.meta && (this.meta.owner !== owner || this.meta.url !== this.config.url) && this.read().profiles.length) {
      throw new Error("Ce stockage local est associé à un autre compte. Exportez-le et utilisez un profil de navigateur distinct pour changer de compte.");
    }
    if (!this.meta || this.meta.owner !== owner || this.meta.url !== this.config.url) {
      this.setMeta({owner, url:this.config.url, revision:0, base:null, last:null});
    }
    this.storeSession(session);
    return this.sync();
  }

  storeSession(session) {
    const value = {...session, expiresAt:Date.now() + session.expires_in * 1000};
    this.storage.setItem(SESSION, JSON.stringify(value));
    this.session = value;
  }

  setMeta(meta) {
    this.storage.setItem(META, JSON.stringify(meta));
    this.meta = meta;
  }

  async token() {
    if (!this.session || !this.meta || this.session.user.id !== this.meta.owner || this.config?.url !== this.meta.url) {
      throw new Error("Connectez votre compte pour synchroniser.");
    }
    if (this.session.expiresAt < Date.now() + 60000) {
      const refreshed = await this.request("/auth/v1/token?grant_type=refresh_token", {
        method:"POST", body:{refresh_token:this.session.refresh_token},
      });
      if (refreshed.user?.id !== this.meta.owner) throw new Error("Compte de synchronisation inattendu.");
      this.storeSession(refreshed);
    }
    return this.session.access_token;
  }

  get endpoint() {
    return "/rest/v1/training_snapshots?user_id=eq." + encodeURIComponent(this.meta.owner);
  }

  queue() {
    if (!this.session) return;
    this.notify("Synchronisation en attente");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync().catch(() => {}), 1000);
  }

  sync() {
    if (this.pending) {
      this.again = true;
      return this.pending;
    }
    const operation = async () => {
      this.readSettings();
      if (this.session) return this.syncNow();
    };
    this.pending = (globalThis.navigator?.locks
      ? navigator.locks.request("suivi-muscu-v2:sync", operation)
      : operation())
      .catch((error) => {
        this.notify("Synchronisation en attente", error.message);
        throw error;
      }).finally(() => {
        this.pending = null;
        if (this.again) {
          this.again = false;
          this.queue();
        }
      });
    return this.pending;
  }

  async syncNow() {
    const token = await this.token();
    for (let attempt=0;attempt<4;attempt++) {
      const [row] = await this.request(this.endpoint + "&select=revision,payload,updated_at", {token});
      const {revision:known, base} = this.meta;
      if ((!row || row.revision < known) && known) throw new Error("La copie distante a été supprimée ou restaurée. Les données locales sont conservées.");
      const local = syncPayload(this.read());
      const remote = row ? syncPayload(migrate(row.payload)) : undefined;
      const merged = row ? mergeStates(base ?? undefined, local, remote).state : local;
      const revision = row?.revision ?? 0;
      let saved = row;
      if (!remote || !equal(merged,remote)) {
        const response = await this.request(row ? this.endpoint + "&revision=eq." + revision : "/rest/v1/training_snapshots", {
          method:row ? "PATCH" : "POST", token, prefer:"return=representation",
          body:{user_id:this.meta.owner, revision:revision + 1, payload:merged},
        }).catch((error) => {
          if (error.status === 409) return [];
          throw error;
        });
        if (!response?.length) continue;
        [saved] = response;
      }
      const current = this.read();
      const uncommitted = mergeStates(local, syncPayload(current), merged).state;
      const next = migrate({...uncommitted, active:current.active});
      if (!equal(next,current)) this.apply(next);
      this.setMeta({...this.meta, revision:saved.revision, base:merged, last:saved.updated_at});
      if (!equal(uncommitted,merged)) this.again = true;
      this.notify("Synchronisé");
      return;
    }
    throw new Error("Révision distante modifiée. Une prochaine synchronisation réessaiera.");
  }

  async exportRemote() {
    const [row] = await this.request(this.endpoint + "&select=payload", {token:await this.token()});
    return row?.payload ?? null;
  }

  async removeRemote() {
    clearTimeout(this.timer);
    if (this.pending) await this.pending.catch(() => {});
    const action = async () => {
      this.readSettings();
      const token = await this.token();
      await this.request(this.endpoint, {method:"DELETE", token});
      this.setMeta({...this.meta, base:null, revision:0, last:null});
      await this.signOut(token);
    };
    return globalThis.navigator?.locks ? navigator.locks.request("suivi-muscu-v2:sync", action) : action();
  }

  async signOut(token) {
    clearTimeout(this.timer);
    if (!token && this.pending) await this.pending.catch(() => {});
    if (this.session) {
      try { await this.request("/auth/v1/logout?scope=local", {method:"POST", token:token ?? this.session.access_token}); }
      finally {
        this.storage.removeItem(SESSION);
        this.session = null;
        this.notify("Enregistré localement");
      }
    }
  }
}
