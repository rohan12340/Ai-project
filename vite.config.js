import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Server-side env vars passed to the local API (never exposed to the browser bundle).
const SERVER_ENV = [
  'APP_URL', 'SESSION_SECRET', 'CONTACT_EMAIL', 'ADMIN_EMAILS',
  'BEDROCK_REGION', 'AI_USER_DAILY_LIMIT_USD', 'AI_GLOBAL_MONTHLY_LIMIT_USD',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USERNAME', 'SMTP_PASSWORD', 'SMTP_FROM', 'SMTP_FROM_NAME',
  'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PHONE_NUMBER',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GMAIL_TOKEN_KEY',
]

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const key of SERVER_ENV) {
    if (env[key]) process.env[key] = env[key]
  }

  return {
    plugins: [
      react(),
      {
        name: 'local-api',
        async configureServer(server) {
          const { default: devApi } = await import('./api/dev-middleware.js')
          server.middlewares.use(devApi)
        },
      },
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-router-dom', 'lucide-react'],
    },
  }
})
