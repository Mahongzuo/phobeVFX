# 钟裂 · Bellfall V5

[在线预览](https://mahongzuo.github.io/phobeVFX/) · [直接进入实时演示](https://mahongzuo.github.io/phobeVFX/showcase.html?fps=1)

分享首页播放约 5 MB 的视频。点击进入实时版后才加载约 41 MB 的场景资源。均衡模式限制渲染像素数，较慢设备可选流畅模式，查看细节可选原画。

一段可以在浏览器里暂停、慢放和逐帧查看的三维特效练习。双钟从地面升起，合拢后浮现金钟罩。菲比在腰间蓄力，连斩击碎钟体，最后留下烟尾、花瓣和地面灼痕。

![时停与碎片](docs/f478.jpg)

| 合钟 | 蓄力 | 连斩 | 烟爆 |
| --- | --- | --- | --- |
| ![合钟](docs/f180.jpg) | ![蓄力](docs/f289.jpg) | ![连斩](docs/f352.jpg) | ![烟爆](docs/f590.jpg) |

Three.js 0.187.0 · WebGPU · Blender · 836 帧 · 60 fps 时间轴 · 约 13.93 秒

## 本地观看

准备 Node.js 22（含 npm）、Python 3.10 或更高版本，以及开启硬件加速的 Chrome 或 Edge。Windows 可双击 **Start.cmd**。首次运行需要联网安装 Three.js。也可以在项目根目录执行以下命令。

~~~sh
npm ci
npm start
~~~

浏览器会自动打开本机地址。保留终端窗口，按 Ctrl+C 停止服务。若系统只有 python3 命令，安装依赖后运行 python3 tools/serve.py。网页已附带运行所需的模型、贴图和动画数据，无需安装 Blender。请通过本地服务器或 HTTPS 打开。

- 空格播放或暂停，R 从头播放。暂停后用左右方向键逐帧查看，按住 Shift 每次移动 10 帧。键盘焦点在控件上时先点击画面。
- 拖动时间轴或点击章节跳转，支持 0.25 倍和 0.5 倍慢放。
- 默认启动地址带有 `?fps=1`，显示实际分辨率和实时帧率。用 `?t=4.82` 可直接停在蓄力画面。
- 60 fps 是动画时间基准。实际帧率取决于显卡、窗口分辨率和烟雾覆盖范围。WebGPU 不可用时程序尝试 WebGL 2，推荐使用 WebGPU。

## 从哪里改效果

| 内容 | 文件 |
| --- | --- |
| 时间节点、镜头、角色动作与握柄位置 | [timeline.js](src/showcase/timeline.js)、[camera.js](src/showcase/camera.js)、[cast.js](src/showcase/cast.js) |
| 升钟、符字、钟罩、裂纹 | [summon.js](src/showcase/effects/summon.js)、[ward.js](src/showcase/effects/ward.js) |
| 刃光、残影、地裂与花瓣 | [特效模块](src/showcase/effects/) |
| 体积烟雾采样、受光和消散 | [volume.js](src/showcase/volume.js) |
| 钟体碎片动画和场景后处理 | [vat.js](src/showcase/vat.js)、[stage.js](src/showcase/stage.js) |

烟雾运动预先烘焙为三维纹理序列，浏览器插值相邻帧，并实时计算光照与遮挡。钟体逐块读取位置、缩放和旋转。改变播放位置后，可以直接重建该帧。

## 发布静态网页

运行 `npm run build` 生成独立的 `dist/`。可用 `python -m http.server 8080 --bind 127.0.0.1 --directory dist` 预览，访问 http://127.0.0.1:8080/ 。部署到 GitHub Pages 时将 dist 的内容放在发布分支根目录，保留文件名大小写和 .nojekyll。源码分支使用 npm 安装依赖，直接发布源码分支会缺少 Three.js。

## 制作与素材

- [烘焙、导出和验证步骤](docs/production.md)
- Phoebe 和 Qgirl 的原始三维模型由本项目作者使用 AI 生成。仓库包含绑定、减面后的运行模型。高精度原模可随完整源码包单独提供。
- 本项目参考《VAT & VDB 整合练习》（画面署名「响铃卷」）进行特效复刻。截图与预览视频来自本项目实时渲染。参考视频、原片帧和音乐未随仓库分发。
- Three.js 遵循 [MIT 许可](docs/three-LICENSE.txt)。本项目代码与模型尚未指定开源许可。角色设计及参考作品的相关权利归各自权利人。
