import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import { installChunkFailureFallback } from './utils/chunkFailure'
import { resolveApi } from './api'
import 'element-plus/dist/index.css'
import './shared/theme/tokens.css'
import './shared/theme/element-theme.css'
import './shared/theme/motion.css'
import './styles/main.css'

async function bootstrap(): Promise<void> {
  // Resolve the adapter before any view can call getApi(): in development
  // VITE_API_MODE=mock lazily loads the synthetic adapter; production always
  // uses the HTTP adapter and never ships the mock module.
  await resolveApi()

  installChunkFailureFallback(router)

  const app = createApp(App)
  app.use(createPinia())
  app.use(router)
  app.use(ElementPlus, { locale: zhCn })
  app.mount('#app')
}

void bootstrap().catch((error: unknown) => {
  // Never leave a blank page: surface the failure and keep a readable message.
  console.error('bootstrap.failed', error)
  const host = document.getElementById('app')
  if (host !== null) {
    host.textContent = '应用启动失败，请刷新页面或联系管理员。'
  }
})
