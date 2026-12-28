/* Endereço dos convites: https://<worker>/j#<código>.
   Com o app instalado, o Android nem chega aqui: ele abre o app direto, porque confia no assetlinks.json abaixo
   (App Links). Sem o app, o navegador cai em /j e vai para a página de entrada do site. O código fica depois do "#":
   o navegador o leva junto no redirecionamento e nunca o manda para este servidor. */

/** Certificado que assina o APK. O build do APK confere se é este mesmo. */
export const CERT = '3B:8A:33:A0:DC:13:4C:D3:B2:48:67:15:71:6A:4D:9A:C3:59:35:1D:9A:C6:66:D3:1F:99:0C:CC:54:1A:A4:DF';
const LINKS = JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.russo.paciencia', sha256_cert_fingerprints: [CERT] } }]);

/** Resposta para as páginas abertas pelo navegador ou pelo Android, ou null se o pedido não é daqui. */
export function link(req, env, path) {
  const file = path === '/.well-known/assetlinks.json'; if (!file && path !== '/j' && path !== '/j/') return null;
  const headers = { 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405, headers });
  return file ? new Response(req.method === 'HEAD' ? null : LINKS, { headers: { ...headers, 'Content-Type': 'application/json' } }) : new Response(null, { status: 302, headers: { ...headers, Location: env.SITE + 'entrar.html' } });
}
