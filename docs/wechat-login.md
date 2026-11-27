# 开通微信扫码登录

微信开放平台需要一款审核通过、具有微信登录权限的网站应用。将应用的授权回调域配置为 `www.sugarv.mom`。扫码确认后，浏览器回到 `https://www.sugarv.mom/api/wechat-auth?action=callback`。

在 Vercel 正式环境填写 `WECHAT_APP_ID` 和 `WECHAT_APP_SECRET`，值取自这款网站应用。服务端还需要现有的 `SUPABASE_URL` 或 `VITE_SUPABASE_URL`。如果单独部署在其他域名，把 `WECHAT_SITE_ORIGIN` 设置为准确的 HTTPS 源地址，并同步调整以下地址和微信授权回调域。更新环境变量后重新部署。

在 Supabase 的 **Authentication → Sign In / Providers → New Provider** 中使用手动 OAuth2 配置。请保留该项目原有的登录方式。

| 配置项 | 值 |
| --- | --- |
| Identifier | `custom:wechat` |
| Client ID / Client Secret | 上述网站应用的 AppID 和 AppSecret |
| Authorization URL | `https://www.sugarv.mom/api/wechat-auth?action=authorize` |
| Token URL | `https://www.sugarv.mom/api/wechat-auth?action=token` |
| UserInfo URL | `https://www.sugarv.mom/api/wechat-auth?action=userinfo` |
| Scopes | `snsapi_login` |
| PKCE | 开启 |
| Email optional | 开启。微信向网站提供 OpenID，可使用该身份登录。 |
| Enabled | 开启 |

在 Supabase 的 **Authentication → URL Configuration** 中允许回到 `https://www.sugarv.mom/?login=wechat`。如果该域已经是项目的 Site URL，可沿用现有配置。设备和账号都不用保存 Supabase 管理密钥。

部署后在桌面浏览器打开“使用微信扫码登录”，用手机微信扫描并确认。原桌面窗口应直接进入工作台。退出后用同一个微信账号再扫一次，应回到同一个用户。既有邮箱账号的数据仍归该邮箱身份，系统不会根据昵称自动合并账号。
