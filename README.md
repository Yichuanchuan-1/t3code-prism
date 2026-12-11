# T3 Code Prism

Prism Glass 支持 **Windows x64 版 T3 Code Desktop 0.1.13、0.1.14 和 0.1.15**。它把 Obsidian Prism 的光场、像素角色和分档动效接入 T3 的项目、会话和模型选择器。可以在 T3 的外观设置中切换主题。

## 使用体验

- **项目和对话。** 侧栏按项目组织对话。新建或切换对话时，输入框周围的底光平滑过渡。像素角色会随输入和发送作出反应。
- **会话详情。** 面板顶部显示项目名和整个项目的根目录。「进行中的智能体」逐行显示当前会话的主线程和子智能体，包括 Gemini 和 GPT 的模型名、任务或运行阶段，以及耗时。主线程等待子线程时两者均可见。「已完成的智能体」默认显示最近完成的一项，展开后可按完成时间回看各个线程，点击有对话记录的行即可打开。同一个子线程再次工作时，仍可查看它上次完成的任务。后台任务和交付文件沿用 T3 的会话数据。
- **Token 用量。** 新会话首页提供按项目和时间范围筛选的概览、模型统计和活动热力图。统计取自当前环境保存的 T3 会话与模型用量。服务器沿用 T3 的权限检查。
- **模型与额度。** 模型选择器保留 T3 的搜索、收藏和快捷键。支持多档推理的模型可以用拖动、点击或方向键选择档位。点击主线程标题栏的周额度环，可以在当前会话展开对应账号的小窗，查看额度窗口和重置时间。使用 0.1.14 或 0.1.15 时，小窗还显示 Codex 返回的 Credits 余额。悬停可查看原始精度，缺少读数时显示破折号。

## Windows 自动恢复

在仓库目录运行下列命令，将插件安装到当前用户的 `%LOCALAPPDATA%\T3Code-Prism`。需要 Python 3.11+、pywin32 和 Node.js 20+。安装时可以继续使用正在运行的 T3。

```powershell
npm.cmd ci
python -m pip install pywin32
python desktop.py install --app-dir 'D:\Apps\T3 Code'
```

正常退出 T3 后从开始菜单打开 **T3 Code Prism**，在外观设置选择 **Prism Glass**。安装器也会接管当前用户桌面和开始菜单中直接指向同一个 T3 程序、没有额外参数的默认快捷方式，并保存原件。登录时启动的辅助程序会在更新器重建这些快捷方式后恢复入口。任务栏固定项、命令行和其他自定义启动方式可以直接打开原版 T3。

启动器通过自己启动的桌面进程的私有管道加载独立额度组件。额度来自当前聊天所用环境。打开子智能体后，额度环留在主线程标题栏，点击后的小窗也在主线程范围内展开。主线程变窄时先缩短或隐藏账号名，再折叠成「额度详情」。已加载完整版额度环时，独立组件会自动让位。窗口刷新后会重新加载。更新器若自行打开了没有管道的新窗口，可在手头任务完成后正常退出，再从开始菜单打开一次。

会话详情、首页统计和 Codex Credits 通过本机版本适配接入。启动器先识别原包。对于基于 0.1.15 的更新，它还会逐项核对会话界面、额度协议及服务端处理函数所在的模块，并检查引用是否指向实际文件。若只是重新打包、构建文件改名或无关资源更新，核对通过后就能按新文件名重新构建并缓存完整插件。若相关代码改变，启动器在状态记录中说明原因，独立额度组件继续尝试读取当前界面的额度。新的会话结构需要相应的插件适配。

```powershell
python desktop.py status
```

要停用自动加载和快捷方式维护，运行 `python desktop.py disable`。它会还原仍由 Prism 管理的快捷方式。要同时移除已写入桌面包的版本适配，正常退出 T3 后运行 `python desktop.py restore`。原件按内容哈希保存在同一用户目录的 `originals` 中。如果更新前用旧版安装器安装过 Prism，旧安装器自己的备份和恢复入口仍可使用。

## 手动构建与安装

需要 Windows x64、Python 3.11 或更高版本、Node.js 20 或更高版本，以及本机受支持的 T3 Code 原版资源包。[T3 Code 0.1.15](https://github.com/pingdotgg/t3code/releases/tag/v0.1.15) · [T3 Code 0.1.14](https://github.com/pingdotgg/t3code/releases/tag/v0.1.14) · [T3 Code 0.1.13](https://github.com/pingdotgg/t3code/releases/tag/v0.1.13)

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

项目统计只读取当前环境中有权访问的会话和按日汇总。Token 总量采用服务商报告的输入与输出，缓存读取包含在输入中。0.1.14 和 0.1.15 的额度小窗读取 T3 原生服务商额度，Gemini 环显示对应 Antigravity 账号的 Gemini 周额度。首页的「模型配额」可打开 T3 原生额度页。0.1.13 沿用旧版额度来源。仓库分发插件源码、主题、资源和测试，T3 的桌面资源在使用者本机生成。

## 署名与许可

本项目基于 **Obsidian Prism**，原作者 **RMvdesi**，上游版本为 **v1.0.8**。T3 适配包含项目侧栏、会话详情、额度和用量桥接，以及对光场和输入框动效的宿主适配。代码按 **GPL-3.0-only** 分发。[上游固定版本](https://github.com/RMvdesi/obsidian-prism/tree/c9a3c0f3c5100a48d29663c5f6186a21b23100be) · [许可证](LICENSE) · [原作声明](vendor/NOTICE) · [第三方署名](vendor/THIRD_PARTY_NOTICES.md)
