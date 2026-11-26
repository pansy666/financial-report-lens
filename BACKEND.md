当前公开网页使用浏览器直接调用 DeepSeek。以下为可选的后端部署资料，当前网页没有启用代理。

# 网页模型代理

GitHub Pages 提供网页。选择模型问答后，浏览器仅向管理员在 api-config.json 中设置的 HTTPS 服务发出 POST /api/chat。请求包含问题、最近四轮对话和最多八段相关原文。服务器固定请求模型和系统指令，读取环境变量 DEEPSEEK_API_KEY，校验返回的引文与数值后响应。原文检索在浏览器内完成。

## 开通

1. 使用 [Render 部署入口](https://render.com/deploy?repo=https://github.com/pansy666/financial-report-lens) 在自己的账户创建项目。配置使用免费实例。将新生成的完整密钥填入私有环境变量 DEEPSEEK_API_KEY。密钥显示名称可自定，服务器使用的模型 ID 是 deepseek-flash。
2. 部署成功后，复制服务页面提供的实际 HTTPS 地址。打开该地址下的 /health 应显示 {"ok":true}。
3. 在本 GitHub 仓库的 api-config.json 中，将 origin 的值设置为上述 HTTPS 地址并提交到 main。此文件仅放服务地址。GitHub Pages 完成发布后，打开原网页，载入示例并查询季度营业收入，核对第 2 页的 12.00 亿元。

## 暂停和恢复

在自己的 Render 服务管理页执行 Suspend Service，即可停止后续调用。恢复时选择 Resume Service。已经到达 DeepSeek 的请求可能已产生用量。也可以在服务 Environment 中将 CHAT_ENABLED 设为 0 并部署，以返回明确的暂停提示；设为 1 并部署可恢复。

单实例每个滚动小时最多发起 30 次上游请求，每次最多返回 1100 tokens。重启会重置计数。公网接口由站点所有者付费，速率限制是防止突发用量的措施。需要硬性限制账户消费时请同时管理供应商余额。Render 免费服务闲置后会休眠，首次问答可能需要等待唤醒。
