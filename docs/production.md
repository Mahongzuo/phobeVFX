# 制作与复查

所有命令从项目根目录执行。播放只需要 README 中列出的运行环境。以下步骤用于修改或重建素材，会覆盖相应输出，建议在副本中执行。

## 可编辑工程

[Fracture.blend](../blender/showcase/Fracture.blend) 包含钟体破碎场景及内嵌铜材质。完整镜头由网页组合角色、碎片、体积烟雾和后处理。最终效果以 showcase.html 为准。

安装可选的 Python 制作工具依赖。

~~~sh
python -m pip install -r requirements-tools.txt
~~~

| 任务 | 命令或输入 |
| --- | --- |
| 程序化地面、铜钟、烟纹理 | python tools/bake_textures.py |
| 从标记点拟合镜头 | python blender/showcase/camera_solve.py |
| 重建钟体、碎片和逐帧变换 | blender -b --factory-startup --python-exit-code 1 -P blender/showcase/fracture_vat.py |
| 烘焙 Mantaflow 烟雾 | blender -b --factory-startup --python-exit-code 1 -P blender/showcase/sims.py |
| 升烟和分缕烟尾 | python blender/showcase/trails.py，随后运行 python blender/showcase/veil_v4.py |

建议使用 Blender 5.2。流体导出依赖 Blender Python 中的 openvdb。可在 sims.py 命令末尾追加 `-- blast` 单独烘焙。临时 VDB 缓存体积较大，仓库只保留脚本和网页所需的压缩结果。不同软件版本重烘焙后可能产生差异。

## 重建角色

完整源码包包含 Characters/Phoebe/ 和 Characters/Qgirl/，各存一个原始 GLB。使用精简仓库时，只有重新减面和绑定才需要补齐原模。脚本按原模型比例和特征点处理，换用其他模型时需调整。工具通过 npx 调用 gltfpack 1.3.0。blender/shot.json.gz 是角色接触点计算所用的输入。V5 的最终动作还会在网页中调整。

~~~sh
python tools/build_characters.py --character Phoebe
python tools/build_characters.py --character Qgirl
~~~

## 按帧渲染

先安装 Google Chrome。脚本使用单独的本地测试浏览器，配置针对 Windows。下面第一条命令适合快速检查。后两条需要完整帧序列和带 libx264 的 FFmpeg，输出到 preview/。

~~~sh
python tools/showcase-v2.py 15,130,180,289,352,478,590,790 --v5
python tools/showcase-v2.py 0:836 --full --v5
python tools/encode-showcase-v2.py --v5
~~~

文件名沿用早期工具名。--v5 选择输出目录，渲染内容取自当前源码。若要额外生成左右对照视频，可自行准备有权使用、已对齐的 60 fps 参考片，执行 `python tools/compare-ref.py extract VIDEO`，再运行编码命令。没有参考帧时只生成独立成片。

安装 NVIDIA 驱动且 nvidia-smi 可用时，可运行 `python tools/bench-showcase.py --v5` 检查 1080p 帧间隔与重复跳帧结果。显存读数涵盖整张显卡。

## 首次播放预热

实时版会在遮罩后依次渲染代表帧，提前创建不同特效需要的管线、贴图和后处理资源。准备完成后回到请求的时间点，再开始播放。这个过程会增加启动等待时间，优先减少第一次升钟、蓄力和烟爆时的停顿。它保留当前画质档的分辨率、体积采样和粒子数量。

在实时页地址后加 `&warmup=0` 可关闭预热（例如 showcase.html?fps=1&warmup=0）。离线逐帧导出默认跳过预热。运行 `python tools/bench-first-play.py --both` 可在两个独立 Chrome 会话中测量准备时间、首次完整播放的帧间隔和八个检查帧的 PNG 一致性。测试在本机服务器上进行，公网下载时间和不同显卡的表现会有差异。
