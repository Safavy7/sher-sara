/// <reference types="vite/client" />
import type { Api } from '@core/api'

declare global {
  interface Window {
    api: Api
  }
}
