import {defineConfig,devices} from "@playwright/test";

const url = "http://127.0.0.1:4173";
const launchOptions = process.env.TRAINING_CHROMIUM ? {executablePath:process.env.TRAINING_CHROMIUM} : {};
export default defineConfig({
  testDir:"./tests", testMatch:"*.spec.mjs", fullyParallel:true, workers:2,
  use:{baseURL:url,launchOptions,trace:"retain-on-failure"},
  projects:[
    {name:"Android émulé",use:{...devices["Pixel 7"],defaultBrowserType:"chromium",launchOptions}},
    {name:"Chromium desktop",use:{...devices["Desktop Chrome"],launchOptions}},
  ],
  webServer:{command:"npm run serve",url,reuseExistingServer:!process.env.CI},
});
