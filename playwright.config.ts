import {defineConfig,devices} from '@playwright/test'

export default defineConfig({
  testDir:'./e2e',
  timeout:45000,
  retries:process.env.CI?1:0,
  workers:2,
  reporter:'list',
  use:{baseURL:'http://127.0.0.1:4317/quota-flow/',locale:'zh-CN',timezoneId:'Asia/Shanghai',screenshot:'only-on-failure',trace:'retain-on-failure'},
  projects:[
    {name:'chromium',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:972}}},
    {name:'iphone',use:{...devices['iPhone 13'],browserName:'webkit'}},
    {name:'ipad',use:{...devices['iPad (gen 7)'],browserName:'webkit'}},
  ],
  webServer:{command:'npm run preview -- --port 4317 --strictPort --base /quota-flow/',url:'http://127.0.0.1:4317/quota-flow/',timeout:30000},
})
