import { enhanceLogin } from './enhance'

const fallback = document.querySelector<HTMLElement>('#lifeos-login')
if (fallback) enhanceLogin(fallback)
