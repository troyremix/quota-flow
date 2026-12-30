# QuotaFlow 2.3

[打开网页版](https://troyremix.github.io/quota-flow/) · [手机截图](docs/mobile.png) · [桌面截图](docs/desktop.png) · [构建与发布](https://github.com/troyremix/quota-flow/actions/workflows/pages.yml)

在同一页查看 AI 订阅、剩余额度、已用比例和重置时间，还可以跟踪项目和会话。优先适配 iPhone，也可以在 iPad 和电脑使用。界面跟随系统切换浅色与深色，重置日程按本机日期分组。GitHub Pages 版无需登录，数据留在当前浏览器。

<p align="center">
  <img src="docs/mobile.png" alt="手机上的 QuotaFlow 示例空间" width="22%">
  <img src="docs/desktop.png" alt="电脑上的 QuotaFlow 示例空间" width="75%">
</p>

## 2.3 新模型自动补全

私密版收到 Windows 助手 2.0 的模型扫描结果后，遇到新型号会在后台检查公开目录和榜单。新型号可以直接出现在模型库里，无需为每次上新重新发布应用或安装助手。首次发现仍需要助手实际扫描到模型。

有规格就先显示输入能力，有成绩就先显示分数和名次。缺少的资料显示「待收录」，后续扫描或打开详情时继续检查。仅匹配支持的厂商、准确版本和测试配置。推理档位单独处理，Mini、Pro、Preview 等版本不互借成绩。私有别名、不同命名格式或榜单改版可能需要额外适配。

<p align="center">
  <img src="docs/score-astra.png" alt="GPT 的文本评分、输入能力和终端任务完成率" width="35%">
  <img src="docs/score-neon.png" alt="Gemini 的多模态能力和各项排名" width="35%">
</p>

点首页模型名称、清单条目或画廊里的版本，查看对应型号的能力和公开成绩。点分项可以直接打开来源。标题栏的书签可随时置顶或取消。

- **输入能力**　按 [OpenAI](https://developers.openai.com/api/docs/models)、[Google](https://aistudio.google.com/docs/models) 和 [Anthropic](https://platform.claude.com/docs/en/models/overview) 的型号文档区分原生输入与工具能力。厂商资料暂缺时，可显示 [OpenRouter](https://openrouter.ai/models) 明确列出的输入类型并标明来源。实际上传格式以客户端为准。
- **用户偏好**　[Arena](https://arena.ai/leaderboard/chat/text) 的文本、编程、数学、中文、图像和文档榜独立计分。名次和总数来自各自榜单，分数取整。点开「评分说明与测试样本」可核对档位、排名区间和票数。
- **任务完成率**　[Terminal-Bench 4.1](https://www.tbench.ai/) 按具体客户端、模型和推理档位统计，保留官方并列排名。榜单总数包含同一型号的不同测试配置。优先显示点选档位，其次显示该榜收录的最高推理档位。缺少对应成绩时省略该项，未知版本不套用相似型号。
- **更新与离线**　通常各榜成功后缓存 24 小时，失败后 1 小时可重试。发现新型号可提前检查，同一来源 1 分钟内合并重复请求。厂商目录按批次核对，优先检查新增条目。已打开的详情会读取后台返回的结果，浏览器保留带日期的副本。GitHub Pages 公开演示版使用随版本发布的离线快照。
- **隐私**　服务端只读取固定的公开目录、由这些目录列出的厂商文档和公开榜单。请求不包含你的账户、个人模型列表、额度或会话内容。手机仅向同站点请求公共数据，再与自己的型号匹配。

维护时用 `npm run refresh:boards` 刷新离线快照。所有榜单校验通过后才会写入。`src/core/modelSpecs.ts` 保留离线可用的已核对规格。私密版复用 `drizzle/0005_benchmarks.sql` 的公共缓存表，保存榜单和公开目录。

## 2.1 模型库

<p align="center">
  <img src="docs/live.png" alt="两组独立显示的额度窗口" width="29%">
  <img src="docs/models.png" alt="Codex 可选模型与推理强度" width="29%">
  <img src="docs/gallery.png" alt="系列画廊和版本选择" width="29%">
</p>

截图使用隔离的测试数据。图中名称和额度仅演示界面，实际可选模型取决于已登录的客户端。

- **首页直显**　订阅卡片显示模型名称和推理强度。未置顶时展示默认模型及另一款可选模型，优先展示不同系列。没有默认标记时按检测列表取第一款。点书签可为每个订阅置顶最多两款，再次点按可取消。两项都已占用时新选择会替换第二项，可立即撤销。
- **清单与画廊**　点「全部」进入模型库。清单默认展示所有模型，相同的推理档位在顶部显示一次。右上角可切换系列画廊，按名称、版本或标识搜索，点模型或版本查看详情并复制原始标识。私密版将视图偏好与置顶选择保存在个人空间，跨设备同步。GitHub Pages 的示例空间使用公开型号演示，偏好独立保存在本机。
- **账号可选模型**　私密版配对 [Windows 助手 2.0](https://github.com/troyremix/quota-flow/releases/latest/download/QuotaFlowSetup.exe) 后可直接查看真实名单和[各档位的模型标识](docs/antigravity.png)。助手在首次成功读取额度后、此后约每 15 分钟，通过 [Codex App Server](https://developers.openai.com/codex/app-server/) 的 `model/list` 和 [Antigravity CLI](https://antigravity.google/docs/cli) 的 `agy models` 查询可选列表，不创建对话。也可右键 Windows 托盘图标，点「立即检测模型」。同一模型的推理强度合并展示。不同模型可能共用一组额度。
- **变化记录**。首次成功读取建立基准。之后新检测到的模型标记 7 天，改名和增减推理强度不重复标新。连续两次成功读取都缺少的条目会单列，读取失败时保留上次列表和时间。电脑离线时，列表仅代表上次结果。助手只能反映这台电脑已登录的 CLI 列表，无法确认其他客户端或账号的权限。
- **官方模型动态**。私密版打开此页时检查 [Codex 发布日志](https://learn.chatgpt.com/docs/changelog) 和 [Antigravity 发布日志](https://antigravity.google/docs/changelog)，每个平台列出最近 5 条可识别的模型发布记录，正常缓存 6 小时。公告与账号权限分开。电脑关机时仍可查看公告。GitHub Pages 版提供官方链接。
- **用量报告**。按本机日期切换近 7 天或 30 天，分别查看各额度窗口的已确认重置、平均消耗、重置前剩余、用尽周期和最近 48 小时的读数。每半小时保留最后一次采样，不填补离线间隔。已结束的周期中，只有重置前 3 分钟内的最后一笔读数参与均值，曾观测到 0% 的周期计为用尽。助手没有采到的历史不能补算。手动订阅单列重置和校准次数。费用按币种分开，本月每活跃日费用等于折合月费除以本月有会话的天数。
- **系统通知**。默认关闭。iPhone 和 iPad 需要 iOS 或 iPadOS 16.4 以上，用 Safari 将私密版添加到主屏幕，从主屏幕打开，在「设置 → 系统通知」中选择事件并授权。可发送测试通知，或按设备选择低余额、用尽、重置前半小时仍有余额、已确认重置、新增模型和免打扰时段。自动通知依赖 Windows 的新读数，静默时段跳过的事件不会补发。锁屏可能显示额度与模型名称。
- **自动记录会话**。默认关闭。在 Windows 托盘右键开启后，助手约每 3 分钟读取各客户端最近最多 80 条会话的元数据，只向私密版发送来源、经过散列的编号和最后活动时间。Codex 请求当前账号的会话，Antigravity 的列表可能包含本机其他账号。每条会话仅保留最后活动时间，不计算消息条数、时长或消耗。近期自动列表最多 500 条，随新读数清理超过 90 天的记录。手动补充标题、项目或笔记后保存到个人账本。关闭自动记录会停止更新，已有记录保留。

## 在私密版同步 GitHub 项目

<p align="center">
  <img src="docs/github.png" alt="GitHub 项目列表，示例数据" width="29%">
  <img src="docs/github-edit.png" alt="手动修正进度，示例数据" width="29%">
</p>

打开私密版「我的空间 → 项目」，云端会发现已配置账号名下的公开仓库。进入项目页或从后台回到应用时会检查上次读取时间。持续在前台使用时约每 5 分钟检查一次，所有设备共享服务端缓存。关掉 Windows 电脑也能用。关闭应用后没有后台轮询，下一次打开会检查更新。GitHub Pages 本机版和示例空间不访问 GitHub 项目接口。

- **查看进度**。点项目名称，查看默认分支的提交数、最近提交、Issues、PR、里程碑及关联会话。进度按已完成的 Issues 除以有效 Issues 总数计算，排除 PR、重复项和已关闭且不计划处理的任务。可以改为跟踪一个里程碑。没有有效 Issues 时，尝试读取 README 的勾选清单。无可计数任务时显示「待评估」，提交次数仅表示活动量。
- **修正进度**。点右侧数字或「待评估」，选「手动修正」并保存。也可在记录会话时修正。手动值会跨设备同步，后续提交不会覆盖它。切回「自动同步」并保存，即可重新按任务计算。操作只影响 QuotaFlow。
- **整理项目**。点项目名称可以查看最近提交的首行、置顶项目或自填「下一步」。置顶与备注随个人账本同步，不写回 GitHub。默认隐藏 Fork 和已归档项目。点上方 GitHub 可管理显示范围、隐藏单个项目或暂停同步。通过「关联已有项目」保留原有名称和会话。仓库改名不影响关联。解除关联后原始项目进度重新显示，已归入的会话仍留在原项目中。
- **连接私有仓库**。在「项目 → GitHub → 在 GitHub 上授权」中，使用仓库所属账号点 Create GitHub App，选好仓库后点 Install。应用仅请求元数据、内容、Issues 和 PR 的读取权限。选定仓库时，以后新增的私有仓库需要在 GitHub 中加入授权范围。GitHub 允许读取的个人 Projects 看板按任务完成状态单独展示。权限不足时显示说明，仓库可继续同步。
- **数据与权限**。服务端使用短期安装凭证，应用私钥加密保存。云端缓存仓库元数据和任务统计，客户端仅缓存公开仓库的同步结果。个人账本和备份含项目偏好、手动进度以及记录会话时保存的项目名称，不含密钥或 GitHub 代码。点「移除连接」可清除私有项目缓存和应用密钥。要撤销 GitHub 的安装，请在 [GitHub 应用设置](https://github.com/settings/installations) 中卸载。
- **同步限制**。公开读取使用 GitHub 的共享匿名请求额度，授权后使用独立额度。遇到限流会保留上次读数并显示重试时间。共享 API 等待期间，云端通过 GitHub 公开的默认分支 Atom 订阅检查最近活跃的最多 16 个非归档公开仓库，若有新提交也会检查其中的 README 任务。只显示已确认的最近提交与新增条数，仓库总数、Issues 和 PR 等待 API 恢复后再更新。仓库有变化时优先更新，未变化的任务会定期复查。单次同步有请求预算，暂时不完整的数据会标注待更新。每个仓库最多处理 1,000 条 Issues 与 PR，最多显示 25 个有任务的里程碑。仅尝试读取前 30 个看板，每个看板超过 100 项时不使用不完整的计数。

## 自动读取 Codex 与 Google AI

[安装或修复 Windows 助手](https://github.com/troyremix/quota-flow/releases/latest/download/QuotaFlowSetup.exe) · [Windows x64 便携版](https://github.com/troyremix/quota-flow/releases/latest/download/QuotaFlow-Windows-x64.zip) · [源码](desktop/) · [软件包与校验文件](https://github.com/troyremix/quota-flow/releases/latest)

<p align="center">
  <img src="docs/windows.png" alt="电脑已连接到私密空间，使用测试数据" width="52%">
</p>

上图为测试读数。首次打开私密版会显示连接引导，收到真实数据后才显示额度。点按订阅可查看分组用量、预计或已确认的重置时间与重置次数。

这项功能需要配套的私密版和一台已登录的 Windows 10 或 11 电脑。公共 GitHub Pages 只处理本机数据。公开下载包不包含私密版地址或登录凭证。

**已配对但查询失败时**，在 Windows 右下角托盘退出旧助手，运行 `QuotaFlowSetup.exe`，点「是」。它会保留配对并自动检测。需要登录的项目点「官方登录」即可。请勿先断开电脑，断开会清除自动读数和重置统计。

安装器包含与便携版相同的应用，安装到 `%LOCALAPPDATA%\QuotaFlowSync\App` 并创建开始菜单快捷方式。只有选择修复时才会按需从 OpenAI GitHub Releases 或 Google 官方下载缺失或兼容性有问题的工具，合计最多约 543 MB，临时文件和解压需约 1 GB 空间。SHA-256 或 SHA-512 校验通过后才会使用。它们在 `%LOCALAPPDATA%\QuotaFlowSync\Tools` 下独立保存，不更改 PATH 或覆盖系统客户端。安装器不会自动为你勾选开机启动。

**首次使用**可安装上面的修复版，也可使用便携版。

1. 用个人订阅账号登录官方 [Codex CLI](https://developers.openai.com/codex/cli/) 和 [Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli#setup)。若尚未登录，请在 Windows 终端分别执行 `codex login`、`agy login`。Codex 选择 ChatGPT 登录。Antigravity 选择个人 Google 账号。API 密钥不能提供个人订阅额度。
2. 在 Windows 使用安装器，或解压完整 ZIP，运行 `QuotaFlowSync.exe`。需要 .NET Framework 4.8 和 Microsoft Edge WebView2。软件包未做商业代码签名，可比对 Release 中的 SHA-256 校验文件，不需要管理员权限。
3. 从私密版「设置 → 自动同步」复制地址到助手，使用与手机相同的 ChatGPT 账号登录私密版，点「连接这台电脑」。可选择随 Windows 启动。关闭窗口后助手会在系统托盘继续运行。开机时网络还没连上，助手会自动重试加载私密版。若内嵌登录受限，选「浏览器连接」，允许访问本机网络，登录完成后根据提示再点一次这个按钮。浏览器模式需要保留对应标签页，浏览器休眠可能延迟同步。
4. 用 iPhone、iPad 或电脑登录同一私密版。私密版默认进入「我的空间」，尚未连接时显示连接引导。iPhone 推荐在 Safari 分享菜单里选「添加到主屏幕」。无需复制日志或反复录入用量。

助手使用 [Codex App Server](https://developers.openai.com/codex/app-server/) 的 `account/rateLimits/read` 和 [Antigravity](https://antigravity.google/docs/cli/commands/usage) 的 `agy usage --json`，不创建模型对话。Google AI 读数代表 Antigravity 模型组的订阅额度，与 Gemini 网页、AI Studio 或 Google Cloud 计费额度各自独立。桌面端没有可用的命令行工具时，请单独安装或更新 CLI 并重启助手。

- 正常运行时约每分钟读取。手机前台每 15 秒检查私密版，打开或回到前台时会立即检查。较旧的读数可触发一次提前刷新。电脑关机、休眠、掉线或退出助手会中断更新，不能保证秒级实时。
- 首页显示 Codex 和 Gemini 主组，其他组在详情分开显示。一个组的短期和每周限制同时生效。缺失的比例或时间不会猜测。超过 3 分钟、平台读取失败、已到重置点但尚未确认的读数标为待更新，不计入当前可用订阅。每个窗口只在观察到下一周期时累计重置，长时间掉线可能少计。重置券与重置次数分开显示。
- Gemini 额度为 100% 时，Antigravity 有时会返回从查询时刻起整整 5 小时或 7 天的重置时间。应用把这类时间标为「预计」，保留平台读数，但不据此生成日程、倒计时或日历提醒。预计时间随查询推移不会增加重置次数。
- 每种服务只有一个启用中的手动订阅时，沿用它的名称、价格和会话关联，保留原始手动记录。连接期间会话不再重复扣费。存在多个同类订阅时，自动读数单独显示。可在自动订阅详情的「套餐与费用」维护名称和价格。备份只包含自填的套餐与订阅资料、项目和会话。断开或更换电脑会清除自动读数、统计、模型历史和未编辑的自动会话，保留手动记录。
- 助手发送随机配对编号、状态、额度、窗口长度、重置时间、可选的重置券数量、模型标识和显示名、推理强度及默认标记。自动会话元数据仅在主动开启后同步。助手不读取凭证文件，不上传 CLI 原始响应、账号名、路径、会话标题、内容或错误日志。浏览器备选连接只在用户点击后启用，监听本机回环地址，每次需要临时随机值和匹配的私密站点来源。
- 停用时，在私密版「设置 → 自动同步」断开电脑。取消随 Windows 启动并从托盘退出后，可删除开始菜单中的 QuotaFlow 快捷方式、便携版目录和本机配置目录 `%LOCALAPPDATA%\QuotaFlowSync`。清除手机浏览器的站点数据也会清除该设备缓存。

## 使用本机版

1. 在手机 Safari 中打开 [QuotaFlow](https://troyremix.github.io/quota-flow/)，选「分享 → 添加到主屏幕」。安装后从主屏打开并联网加载一次。电脑可从 Chrome 或 Edge 安装，macOS 也支持 Safari 的「添加到程序坞」。
2. 首次进入是独立的「示例空间」。点右上角的空间名切换至「我的空间」，或直接添加首个订阅。示例里的价格、周期和用量仅供演示。
3. 在订阅详情中核对每项额度的上限、百分比、重置时间与周期。模板可以修改。服务商按照首次使用时间启动新周期时，选择「仅重置一次」，下一轮开始时再填写新时间。
4. 记录会话时可关联项目、填写链接、笔记、时长和**本次新增消耗**。使用「更新额度」按平台实际数字校准。不要把已校准的消耗再记一遍。
5. 在「会话 → 导入」选择 ChatGPT 或 Claude 的 conversations.json、Codex 的 session_index.jsonl 或单次会话 JSONL、Claude Code 会话 JSONL。可多选同一服务的文件，预览后勾选会话并指定订阅和项目。同一会话的标识在一个空间内只导入一次。只保存标题、时间、归属和去重标识，不会上传原始日志、猜测消耗或改变项目进度。每个文件最多 24 MB，合计最多 64 MB。
6. 进入「设置 → 重置日程」可单独或批量下载下一次重置的日历事件。导入日历后默认提前 30 分钟提醒，剩余时间不足时自动缩短。修改重置时间后需要自行更新日历。

## 数据与计算

- GitHub Pages 版默认只写入本机浏览器的 IndexedDB。不会读取第三方账号，不收集任何密钥，也不会把私人记录推送到 GitHub。不同浏览器、设备和 iOS 主屏应用可能使用不同的存储空间。移除应用、清除浏览器数据前请导出备份。
- 「设置 → 备份与迁移」支持 JSON 导出、系统分享和恢复。备份含明文笔记。恢复只替换选中的空间，操作前会显示数据量。
- 同一订阅受多个窗口限制时，主组内需要各窗口均有余额才计为可用。主组不可用时，其他组单独列出。手动订阅显示各自限制中最低的剩余比例。总览不合并不同订阅的额度，不做使用推荐。
- 短时窗口按实际经过的小时重置。日、周、月周期沿用录入时的时区。月末缺少对应日期时使用当月最后一天，下月恢复原始日期。长时间未打开时按跨过的周期数补算，不要求浏览器后台运行。
- 每次校准建立新的用量基准。早于基准或本周期的会话只影响历史，修改或删除它们不会再次改动余额。删除项目或订阅保留会话标题和原有归属。
- 可粘贴 Codex 状态输出或选择 Codex 本地 JSONL 日志，识别最新的 rate_limits。也支持 Claude Code 状态栏的 five_hour、seven_day 用量 JSON。会过滤上下文和缓存比例。带有采集时间的用量会计入采集之后的会话消耗。过期窗口会被跳过。原始文件留在本机，保存前应核对来源、百分比和时区。其他平台可以直接填数字。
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

`npm run verify` 包含单元测试、TypeScript 检查、Vite 构建和 PWA 资源校验。浏览器测试使用生产包和仓库子路径，覆盖移动 WebKit、平板、桌面 Chromium、深色模式、横屏、跨天日程对齐、数据持久化与离线重新打开。

私密版需要可信的登录网关和 D1 数据库（迁移见 `drizzle/`）。网关必须校验并覆盖身份头 `oai-authenticated-user-id`。在服务端设置 `QF_GH_ACCOUNT`（GitHub 登录名和数字用户 ID，以英文冒号分隔）、`QF_GH_VIEWER`（私密版所有者的网关用户 ID，或使用下述固定配对身份）和 `QF_GH_KEY`（32 个随机字节的 Base64，作为机密保存）。部署后保持加密密钥稳定。不要把密钥写进仓库、前端环境变量或聊天记录。未配置 GitHub 时仍可使用手动项目。

若启用 Web Push，应用迁移 0004，并将一对固定的 P-256 VAPID 密钥以 JSON 对象保存为服务端机密 `QF_PUSH_KEYS`。`publicKey` 是未压缩公钥的无填充 Base64URL 编码，`privateKey` 是 JWK 的 `d` 字段。每台设备单独订阅，推送通过浏览器的推送服务加密投递。保持密钥不变，避免已订阅的设备需要重新注册。未配置时仍可同步额度与模型。

对只有一个已验证 Windows 配对的私密站点，可将 `QF_GH_VIEWER` 设置为 `paired-owner:v1`。迁移 0003 仅在已有唯一配对账号且已成功收到数据时固定该账号。身份在数据库内比对，此后关闭电脑、断开或更换助手均不会改变授权对象。如果迁移时没有唯一身份，该模式拒绝访问，需要配置明确的所有者 ID。

Windows 助手的协议和隐私测试使用 .NET 8 SDK，可运行 `dotnet run --project desktop/Tests -c Release`。Windows 工作流还会检查未登录的官方 CLI、隐藏窗口后的 WebView2 通信，编译 .NET Framework 4.8 版并解压运行自检。自行部署时，应将 `desktop/Core/Location.cs` 中的站点指纹改为目标 HTTPS 源地址（不带路径或末尾斜杠）的 SHA-256，再自行构建。

## 自动发布

默认分支 main 每次推送都会运行 [Verify and deploy QuotaFlow](https://github.com/troyremix/quota-flow/actions/workflows/pages.yml)。通过单元测试、打包校验和浏览器测试后，工作流自动将同一个生产包发布到专用的 gh-pages 分支。拉取请求只验证，不发布。也可以通过 Run workflow 手动触发。

涉及 `desktop/` 的主分支更新会单独在 Windows 上执行测试，发布新的 [Windows 软件包](https://github.com/troyremix/quota-flow/actions/workflows/windows.yml)。已安装的助手不会自动下载或执行新程序。更新助手时请退出托盘中的旧版，再使用最新版。

仓库目前使用 GitHub Pages 的 gh-pages 分支根目录。工作流会确认 Pages 已安排构建，并在发布后比对在线版本与本次提交。若仓库切换为 GitHub Actions 模式，改由官方部署步骤发布。请勿手动修改构建分支。

资源引用和 Service Worker 使用相对路径。更新后从后台切回应用可以检查新版本，出现提示时刷新即可。前端静态资源与个人记录分开保存。

## 可选的私密部署

公共网页的前端也可以通过具备身份校验的私密网关运行。worker/ 中的服务端只接受托管平台验证过的身份，请勿直接把它放在允许客户端伪造身份头的公网服务上。D1 的记录按站点用户 ID 隔离，通过版本号写入，遇到冲突时由用户选择保留哪个版本。大于 1.75 MB 的文档采用压缩存储。单次同步请求最多 8 MiB，压缩编码后限 1.75 MB，超出后会提示备份。默认 GitHub Pages 构建不会连接该数据库。

私密网关仅向指定的 GitHub 发布分支发出无凭证的静态资源请求，网站脚本随仓库中通过测试的前端更新。私密服务在收到访问请求时检查版本，正常情况下每两分钟检查一次。私密记录不会回传 GitHub。网关后端本身与数据库迁移单独部署。若要使用自己的分支，请先更改 worker/release.ts 中的来源。不要把密钥、私密部署配置或业务数据提交到仓库。

## 开源组件

界面使用 React、TypeScript、Vite、Lucide、Inter 和 Lobe Icons。服务标志用于识别各自的产品，其商标归对应权利人所有。本项目与所列 AI 服务独立。
