import { createApp } from 'vue'
import '@nextcloud/dialogs/style.css'
import '@nextcloud/password-confirmation/style.css'
import './css/soothing/tokens.css'
import './css/soothing/components.css'
import { registerFonts } from './fonts.js'
import App from './App.vue'

registerFonts()
createApp(App).mount('#folder-retention-admin')
