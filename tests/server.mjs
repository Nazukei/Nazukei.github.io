import http from "node:http";
import {createReadStream} from "node:fs";
import {stat} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {resolve, sep} from "node:path";

const root = fileURLToPath(new URL("../",import.meta.url));
const types = {html:"text/html; charset=utf-8",mjs:"text/javascript; charset=utf-8",js:"text/javascript; charset=utf-8",
  css:"text/css; charset=utf-8",webmanifest:"application/manifest+json",png:"image/png",woff2:"font/woff2"};
const port = +(process.env.TRAINING_TEST_PORT || 4173);
const files = /^\/(?:index\.html|manifest\.webmanifest|sw\.js|(?:app|icons)\/[a-z\d.-]+)$/i;
http.createServer(async (req,res) => {
  const url = new URL(req.url,"http://localhost");
  const path = url.pathname === "/" ? "/index.html" : url.pathname;
  const file = resolve(root,"." + path);
  try {
    if (!files.test(path) || !file.startsWith(root.endsWith(sep) ? root : root + sep) || !(await stat(file)).isFile()) throw new Error();
    res.writeHead(200,{"Content-Type":types[file.split(".").at(-1)],"Cache-Control":"no-cache"});
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end("Introuvable"); }
}).listen(port,process.env.TRAINING_TEST_HOST || "127.0.0.1");
