# 首页空间与动效

参考用户提供的 [Land-book 电商设计目录](https://land-book.com/design/ecommerce)，延续浅色层次、细边框和宽留白。目录中的 [Nossara](https://land-book.com/websites/100924-nossara-imabari-towels-made-in-japan) 与 [Dimwit](https://land-book.com/websites/100080-solid-brass-dimmer-switches) 提供配色和留白参考。首页用本站绘制的矢量机械臂与方块呈现机器人方向，在介绍区直接链接到[学习手帐](study-desk.md)。

机械臂插图位于 `_includes/home-scene.html`。三个精选项目的插图位于 `_includes/featured-art.html`，分别对应简历评估、Dify 应用和电商问数。插图只作装饰，标题、介绍和入口均保留为可访问的文本。窄屏为正文留出空间，深色模式使用独立配色。

- 首页隐藏重复的右侧更新与标签栏。超宽屏首页有 3 至 5 篇非 GitHub 周记时，将最新记录排在个人介绍和精选项目右侧。普通桌面保留下方两列，手机保持紧凑列表。
- 左侧头像单击回首页，450 毫秒内双击或聚焦后按 Shift+Enter 进入 `/station/`。手机展开侧栏后可以连点头像。研究站是公开彩蛋，站内搜索可找到它。“学习档案”打开 `/notes/#topic-explorer` 的主题星图。
- 桌面顶部提供“收起导航 / 展开导航”按钮。左侧导航完整滑出后，内容区扩大；选择写入本地 `site-sidebar`，跨页面与刷新保留。该设置只保存在浏览器，不发送到服务端。
- 小于 850px 时仍使用 Chirpy 原有抽屉与遮罩，桌面收起偏好不影响手机导航。隐藏侧栏会设为 inert，防止键盘进入不可见区域；按钮状态通过 aria-expanded 表达。
- SVG 背景只有 1.5 秒入场，不循环。精确指针最多带来 6px 位移，使用有界请求与 CSS 过渡，触摸不启用。系统选择减少动态效果时，关闭背景、按钮与导航过渡。
- 无脚本时导航保持展开、介绍文字和背景正常显示；本地存储不可用时仍可切换导航。

实现：`home.css` / `home-scene.js` / `site-navigation.css` / `site-navigation.js`；验收：`tools/check_home_space.cjs` 及原有移动菜单、页面切换、React Bits 动效检查。
