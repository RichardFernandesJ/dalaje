import { defineConfig } from 'vite';

// host: true → escuta em IPv4 e IPv6 (localhost pode resolver para 127.0.0.1 ou ::1 conforme o navegador/Windows)
export default defineConfig({ server: { port: 5173, strictPort: true, host: true } });
