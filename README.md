# Open山水 · PICO 版

[English](README.en.md) · [原作](https://github.com/flowith-ai/OpenShanshui) · [原版网页](https://flowith-ai.github.io/OpenShanshui/examples/web/)

把 Flowith 的互动水墨山水改造成可用普通浏览器观看、也可用 WebXR 进入的立体观景体验。保留原版世界布局、570 座绘画山峦、影片路线和四段色彩变化；受版权限制的原版音乐不随本版分发。

- **普通浏览器**：可播放影片、拖动时间轴，或者切换自由飞行。拖动画面转向，用 WASD 移动、Q/E 升降、Shift 加速、1–4 键切换风格。
- **PICO 全空间**：从 HTTPS 页面点「进入 PICO 全空间」。转头观看，低头找到中英水墨画卷。用手柄射线或浏览器手部射线指向「上一景」「下一景」再按扳机或捏合。切换时短暂淡入淡出，不会自动沿影片路线移动。用画卷上的「出画」、头瞄该按钮停留约 1.25 秒或系统返回退出。浏览器若不支持沉浸 WebXR，仍可用窗口模式。
- **语言**：界面提供简体中文和英文切换。
- **本地运行**：在仓库根目录执行 `python3 -m http.server 8000`，访问 `http://localhost:8000/`。GitHub Pages 可从 `main` 分支根目录发布，无需构建，无第三方联网资源。

![窗口模式截图](docs/preview.webp)

## 鸣谢与许可

感谢 **[Flowith](https://github.com/flowith-ai)** 开放 [OpenShanshui / 墨落成山](https://github.com/flowith-ai/OpenShanshui)。本版改编自上游 [a468ff0](https://github.com/flowith-ai/OpenShanshui/commit/a468ff02c67ef5e705d9072b2dd2dfb31346e6f4) 的 `examples/web`，使用其 MIT 授权的画作、场景布局与代码，保留 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。原版音乐与品牌素材不包含在本仓库。Three.js r170 根据 [独立 MIT 许可](vendor/LICENSE-three.txt) 附带。

**验收范围：** 已在桌面 Chromium 验证播放、拖动时间轴、自由飞行快捷键、语言切换、窄视口和模拟拒绝沉浸会话后的回退；双目会话模拟中通过了上一景、下一景、离开、停留取消和窗口状态恢复，PICO 真机双目、手势、舒适性及性能未实测。

## 90 FPS 真机验收

默认使用 0.78 XR 渲染比例、每个固定视点最多 132 张山峦牌面，并简化 VR 的云雾噪声及结束过渡后的贴图采样。窗口模式保留完整渲染。只有运行时明确公布 90 Hz 时才请求，失败时沿用设备所选刷新率。

1. 加 `?xrstats=1` 进入全空间。固定固件、温度和路线；每个观景点静止 10 秒，再以相近速度左右环顾；单独记录首帧、切景和恢复。
2. 退出后在调试控制台读 `getPicoFrameSummary()`。它只统计双目渲染回调的实际间隔（每帧一次），切景、遮挡/不可见和跟踪中断分别切断样本；报告平均 FPS、P95、最大间隔、≥50ms 次数及运行时报告的刷新率。数据不上传，也不持久保存。
3. 以 `?xrstats=1&xrquality=reference` 对照较高渲染比例和原始雾化。交替跑三轮，核对画卷可读性、双目及山体层次。同一轮 90 Hz 的预算是 11.1 ms；应用回调达标不等于合成器显示达标，需同时查看头显合成器工具。

**90 FPS 是目标，不是已取得的真机读数。**
