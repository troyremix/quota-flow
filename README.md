# quota-flow

**QuotaFlow** 是一款中文、iPhone 优先的 AI 订阅额度与项目管理 PWA，也适配 iPad 和桌面浏览器。

## 开始使用

1. 在手机 Safari 中打开 [QuotaFlow](https://troyremix.github.io/quota-flow/)，选「分享 → 添加到主屏幕」。安装后从主屏打开并联网加载一次。电脑可从 Chrome 或 Edge 安装，macOS 也支持 Safari 的「添加到程序坞」。
2. 首次进入是独立的「示例空间」。点右上角的空间名切换至「我的空间」，或直接添加首个订阅。示例里的价格、周期和用量仅供演示。
3. 在订阅详情中核对每项额度的上限、百分比、重置时间与周期。模板可以修改。服务商按照首次使用时间启动新周期时，选择「仅重置一次」，下一轮开始时再填写新时间。
4. 记录会话时可关联项目、填写链接、笔记、时长和**本次新增消耗**。使用「更新额度」按平台实际数字校准。不要把已校准的消耗再记一遍。
5. 进入「设置 → 重置日程」可下载单次日历事件，导入日历后提前 30 分钟提醒。修改重置时间后需要自行更新日历。

## 数据与计算

- GitHub Pages 版默认只写入本机浏览器的 IndexedDB。不会读取第三方账号，不收集任何密钥，也不会把私人记录推送到 GitHub。不同浏览器、设备和 iOS 主屏应用可能使用不同的存储空间。移除应用、清除浏览器数据前请导出备份。
- 「设置 → 备份与迁移」支持 JSON 导出、系统分享和恢复。备份含明文笔记。恢复只替换选中的空间，操作前会显示数据量。
- 同时受多个窗口限制的订阅取最低剩余比例。总览以使用中的订阅为单位求算术平均，暂停的订阅不参与计算。列表按最早的重置时间排序，详细数据按窗口分别记录。
- 短时窗口按实际经过的小时重置。日、周、月周期沿用录入时的时区。月末缺少对应日期时使用当月最后一天，下月恢复原始日期。长时间未打开时按跨过的周期数补算，不要求浏览器后台运行。
- 每次校准建立新的用量基准。早于基准或本周期的会话只影响历史，修改或删除它们不会再次改动余额。删除项目或订阅保留会话标题和原有归属。
- 可粘贴 Codex 状态输出或选择 Codex 本地 JSONL 日志，识别最新的 rate_limits。也支持 Claude Code 状态栏的 five_hour、seven_day 用量 JSON。原始文件留在本机，保存前应核对来源、百分比和时区。其他平台可以直接填数字。
- 图表显示所选时间内的每日会话次数，涨跌幅比较等长的前一时间段。月费按币种分别统计，年费除以 12，留空或暂停的订阅不参与。

## 开发

需要 Node.js 22.14 或以上版本。推荐 Node.js 24。

```sh
npm ci
npm run dev
npm run verify
npx playwright install --with-deps chromium webkit
npm run test:browser
```

`npm run verify` 包含单元测试、TypeScript 检查、Vite 构建和 PWA 资源校验。浏览器测试使用生产包和仓库子路径，覆盖移动 WebKit、平板、桌面 Chromium、数据持久化与离线重新打开。

## 自动发布

在仓库的 Settings → Pages → Build and deployment 中设置 Source 为 **GitHub Actions**。默认分支 main 每次推送都会运行 [Verify and deploy QuotaFlow](../../actions/workflows/pages.yml)。只有检查通过才会发布 dist。拉取请求只验证，不发布。也可以通过 Run workflow 手动触发。

资源引用和 Service Worker 使用相对路径。更新后从后台切回应用可以检查新版本，出现提示时刷新即可。前端静态资源与个人记录分开保存。

## 开源组件

界面使用 React、TypeScript、Vite、Lucide、Inter 和 Lobe Icons。服务标志用于识别各自的产品，其商标归对应权利人所有。本项目与所列 AI 服务独立。
