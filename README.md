# T3 Code Prism

Prism Glass 支持 **Windows x64 版 T3 Code Desktop 0.1.14 和 0.1.13**。它把 Obsidian Prism 的光场、像素角色和分档动效接入 T3 的项目、会话和模型选择器。可以在 T3 的外观设置中切换主题。

## 使用体验

- **项目和对话。** 侧栏按项目组织对话。新建或切换对话时，输入框周围的底光平滑过渡。像素角色会随输入和发送作出反应。
- **会话详情。** 面板顶部显示项目名和整个项目的根目录。「进行中的智能体」逐行显示当前会话的主线程和子智能体，包括 Gemini 和 GPT 的模型名、任务或运行阶段，以及耗时。主线程等待子线程时两者均可见。「已完成的智能体」默认显示最近完成的一项，展开后可按完成时间回看各个线程，点击有对话记录的行即可打开。同一个子线程再次工作时，仍可查看它上次完成的任务。后台任务和交付文件沿用 T3 的会话数据。
- **Token 用量。** 新会话首页提供按项目和时间范围筛选的概览、模型统计和活动热力图。统计取自当前环境保存的 T3 会话与模型用量。服务器沿用 T3 的权限检查。
- **模型与额度。** 模型选择器保留 T3 的搜索、收藏和快捷键。支持多档推理的模型可以用拖动、点击或方向键选择档位。右上角的周额度环按已配置的 Codex 和 Gemini 接入显示，两条 Gemini 接入分别有自己的圆环。详情显示各来源实际提供的用量窗口及重置时间。没有读数时显示破折号。

## 构建与安装

在 0.1.14 的原生额度页，**Codex · Credits** 显示当前账号可用的编辑点数。页面按整点显示，悬停可查看 Codex 返回的原始精度。此项随 T3 原有的额度读取和更新通知一起刷新。账号只返回百分比时，余额显示为「—」。

需要 Windows x64、Python 3.11 或更高版本、Node.js 20 或更高版本，以及本机受支持的 T3 Code 原版资源包。构建器按文件哈希选择对应版本的入口。[T3 Code 0.1.14](https://github.com/pingdotgg/t3code/releases/tag/v0.1.14) · [T3 Code 0.1.13](https://github.com/pingdotgg/t3code/releases/tag/v0.1.13)

在本仓库目录打开 PowerShell。把下面的示例路径换成实际的 T3 安装目录，这个目录中应该能看到 `resources\server.asar`。从已安装的旧版 Prism 升级时，先按下方「恢复」步骤，用旧版构建目录还原原件，再构建新版。

```powershell
$t3 = 'D:\Apps\T3 Code'
npm.cmd ci
npm.cmd test
python build.py --base "$t3\resources\server.asar"
```

构建在本机生成 `build/server.prism.asar`。正常退出 T3 Code 后执行安装命令，再打开 T3，在外观设置中选择 **Prism Glass**。

```powershell
python install.py --app-dir "$t3"
```

安装器验证基线、构建产物和原件备份，再替换已退出的桌面端资源。原件备份与 `resources/server.asar` 同目录。主题默认写入 `%USERPROFILE%\.t3\userdata\themes`。自定义 T3 用户目录可通过 `--theme-dir` 指定实际的主题目录。

## 恢复

切回 T3 内置主题，正常退出桌面端，再在同一份仓库中运行下面的命令。保留本地 `build/manifest.json` 和安装器创建的原件备份，以便原样恢复。

```powershell
python install.py --app-dir "$t3" --restore
```

恢复操作会核对备份并还原桌面资源。主题 JSON 保留在主题目录中，可以从 T3 的外观设置管理。如果 T3 已自动更新，请使用与新版本匹配的适配包。

## 数据来源

项目统计只读取当前环境中有权访问的会话和按日汇总。Token 总量采用服务商报告的输入与输出，缓存读取包含在输入中。0.1.14 的右上角直接读取 T3 原生服务商额度。Gemini 环显示对应 Antigravity 账号的 Gemini 周额度，点环或首页的「模型配额」可打开 T3 原生额度页，查看该账号的各个额度池和重置时间。0.1.13 沿用旧版额度来源。仓库分发插件源码、主题、资源和测试，T3 的桌面资源在使用者本机生成。

## 署名与许可

本项目基于 **Obsidian Prism**，原作者 **RMvdesi**，上游版本为 **v1.0.8**。T3 适配包含项目侧栏、会话详情、额度和用量桥接，以及对光场和输入框动效的宿主适配。代码按 **GPL-3.0-only** 分发。[上游固定版本](https://github.com/RMvdesi/obsidian-prism/tree/c9a3c0f3c5100a48d29663c5f6186a21b23100be) · [许可证](LICENSE) · [原作声明](vendor/NOTICE) · [第三方署名](vendor/THIRD_PARTY_NOTICES.md)
