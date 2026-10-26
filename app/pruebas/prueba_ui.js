/**
 * Prueba automatizada de la interfaz en Electron: recorre bienvenida -> PIN -> verificación -> inicio ->
 * registro -> historial -> ajustes -> bloqueo, tomando capturas en app/pruebas/capturas/.
 * Requiere el simulador del backend corriendo (node herramientas/simulador_backend.js) y config.js apuntando a él.
 *
 * Uso: cd app && npx electron pruebas/prueba_ui.js
 */
const { app, BrowserWindow, ipcMain, safeStorage, net } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');

const RAIZ_WWW = path.join(__dirname, '..', 'www');
const CAPTURAS = path.join(__dirname, 'capturas');
const PUERTO = 47822;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
fs.mkdirSync(CAPTURAS, { recursive: true });

app.setPath('userData', path.join(__dirname, '.electron-prueba'));   // sesión limpia y separada
const esperar = ms => new Promise(r => setTimeout(r, ms));

http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  const ruta = path.join(RAIZ_WWW, url === '/' ? 'index.html' : url);
  fs.readFile(ruta, (err, d) => { if (err) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(ruta)] || 'application/octet-stream' }); res.end(d); });
}).listen(PUERTO, '127.0.0.1');

ipcMain.handle('usdt:http', async (_e, { url, metodo, cabeceras, cuerpo }) => { const r = await net.fetch(url, { method: metodo, headers: cabeceras, body: cuerpo }); return { status: r.status, texto: await r.text() }; });
ipcMain.handle('usdt:cifrar', async (_e, t) => safeStorage.encryptString(t).toString('base64'));
ipcMain.handle('usdt:descifrar', async (_e, b) => safeStorage.decryptString(Buffer.from(b, 'base64')));
ipcMain.handle('usdt:abrir', async () => {});
ipcMain.handle('usdt:guardarArchivo', async (_e, { nombre, base64 }) => { const ruta = path.join(CAPTURAS, nombre); fs.writeFileSync(ruta, Buffer.from(base64, 'base64')); return { ok: true, ruta }; });
ipcMain.handle('usdt:actualizador:soportado', async () => false);
ipcMain.handle('usdt:equipo', async () => 'PRUEBA');

const errores = [];
async function main() {
  const win = new BrowserWindow({ width: 1000, height: 760, show: false, backgroundColor: '#0b0e11', webPreferences: { preload: path.join(__dirname, '..', 'electron', 'preload.js'), contextIsolation: true, sandbox: true } });
  win.webContents.on('console-message', (ev) => { const nivel = ev.level !== undefined ? ev.level : ev; const msg = ev.message || arguments[2]; if (nivel === 'error' || nivel === 3) errores.push(String(msg)); });
  await win.webContents.session.clearStorageData();
  await win.loadURL('http://localhost:' + PUERTO + '/');
  await win.webContents.insertCSS('*, *::before, *::after { animation: none !important; transition: none !important; }');
  await win.webContents.executeJavaScript("window.CONFIG_USDT.API_URL = 'http://localhost:8787/'; window.CONFIG_USDT.TURNSTILE_SITEKEY = ''; true", true);
  const js = (codigo) => win.webContents.executeJavaScript(codigo, true);
  const foto = async (nombre) => { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(CAPTURAS, nombre + '.png'), img.toPNG()); console.log('captura', nombre); };
  const texto = () => js('document.body.innerText');
  const clic = (sel) => js(`(function(){const e=[...document.querySelectorAll('${sel}')].find(x=>x.offsetParent!==null); if(!e) throw new Error('no existe ${sel}'); e.click(); return true;})()`);
  const clicTexto = (t) => js(`(function(){const e=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes(${JSON.stringify(t)})&&b.offsetParent!==null); if(!e) throw new Error('no hay botón ${t}'); e.click(); return true;})()`);
  const escribir = (sel, v) => js(`(function(){const e=document.querySelector('${sel}'); e.value=${JSON.stringify(v)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true;})()`);
  const pin = async (p) => { for (const d of p) { await clicTexto(d); await esperar(60); } await esperar(1500); };
  const esperarHasta = async (fn, ms = 40000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn()) return true; await esperar(400); } return false; };
  const sinCargar = () => js(`!document.body.innerText.includes('Consultando') && !document.body.innerText.includes('Cargando')`);

  await esperar(800);
  await foto('01-bienvenida');
  await escribir('input[type=password]', 'CLAVE-DE-PRUEBA-LOCAL-1234');
  await escribir('input[type=text]', 'PC de prueba');
  await clicTexto('Continuar');
  await esperar(400); await foto('02-crear-pin');
  await pin('123456'); await pin('123456');
  await esperarHasta(sinCargar); await esperar(500); await foto('03-inicio');
  let t = await texto();
  if (!/Tasas del momento/i.test(t)) throw new Error('No llegó a inicio: ' + t.slice(0, 300));
  if (/Consultando/.test(t)) errores.push('Las tasas no cargaron en inicio');

  // Registrar una compra
  await clicTexto('Registrar operación'); await esperarHasta(() => js(`document.body.innerText.includes('Sugerida')`), 30000); await esperar(300);
  await escribir('input[name=montoUsdt]', '100');
  await esperar(300); await foto('04-registro');
  await clicTexto('Registrar operación'); await esperar(3000);
  await foto('05-inicio-con-operacion');
  t = await texto();
  if (!/USDT @/.test(t)) errores.push('No se ve la operación registrada en inicio');

  // Registrar una venta
  await clic('nav .principal'); await esperar(1200);
  await clicTexto('VENTA de USDT'); await esperar(200);
  await escribir('input[name=montoUsdt]', '40');
  await escribir('input[name=comisionUsdt]', '5');
  await escribir('textarea', 'Venta de prueba con comisión');
  await esperar(200); await foto('06-registro-venta');
  await clicTexto('Registrar operación'); await esperar(3000);

  // Registrar un PAGO con Binance Pay (factura en Bs calcula la tasa pactada)
  await clic('nav .principal'); await esperar(1200);
  await clicTexto('PAGO con USDT'); await esperar(200);
  await escribir('input[name=montoUsdt]', '1000');
  await escribir('input[name=contraparte]', 'PROVEEDOR-25 · pagos@proveedor.com');
  await escribir('input[name=referencia]', '455824235065761792');
  await escribir('input[name=facturaVes]', '1000000');
  await esperar(300); await foto('21-registro-pago');
  const tasaPago = await js(`document.querySelector('input[name=tasa]').value`);
  if (!/^1\.000,0000$/.test(tasaPago)) errores.push('La factura en Bs no calculó la tasa pactada (tasa=' + tasaPago + ')');
  await clicTexto('Registrar operación'); await esperar(3000);
  t = await texto();
  if (!/1\.000,00 USDT/.test(t)) errores.push('No se ve el pago registrado en inicio');

  // Historial y detalle
  await clicTexto('Historial'); await esperar(1200); await foto('07-historial');
  await clic('.op'); await esperar(500); await foto('08-detalle');
  // Anular: pide motivo obligatorio y la fila queda tachada como ANULADA
  const clicUltimo = (sel) => js(`(function(){const l=[...document.querySelectorAll('${sel}')].filter(x=>x.offsetParent!==null); if(!l.length) throw new Error('no existe ${sel}'); l[l.length-1].click(); return true;})()`);
  await clicTexto('Anular'); await esperar(300);
  await clicUltimo('.modal .btn.peligro'); await esperar(300);            // sin motivo: no debe anular
  if (!await js(`!!document.querySelector('.modal input.error')`)) errores.push('Anular no exigió el motivo');
  await escribir('.modal input[type=text]', 'prueba de anulación');
  await clicUltimo('.modal .btn.peligro'); await esperar(2000); await foto('18-anulada');
  t = await texto();
  if (!/ANULADA/.test(t)) errores.push('La operación no quedó como ANULADA tras anular');
  const opsAntes = await js(`document.querySelectorAll('.op').length`);
  // Borrar: exige escribir BORRAR y elimina la fila
  await clic('.op.anulada'); await esperar(400);
  await clicTexto('Borrar'); await esperar(300); await foto('19-confirmar-borrar');
  await escribir('.modal input[type=text]', 'BORRAR');
  await clicUltimo('.modal .btn.peligro'); await esperar(2000); await foto('20-borrada');
  const opsDespues = await js(`document.querySelectorAll('.op').length`);
  if (opsDespues !== opsAntes - 1) errores.push('Borrar no eliminó la operación (' + opsAntes + ' -> ' + opsDespues + ')');
  if (/ANULADA/.test(await texto())) errores.push('La operación anulada sigue apareciendo tras borrarla');
  console.log('anular/borrar: operaciones ' + opsAntes + ' -> ' + opsDespues);
  // Modo tabulador: editar una tasa, agregar una fila nueva y guardar
  await clicTexto('Tabla'); await esperar(1500); await foto('22-tabla');
  const filasAntes = await js(`document.querySelectorAll('table.hoja tbody tr').length`);
  await escribir('.celda[data-col="tasa"][data-fila="0"]', '961');
  await esperar(300);
  const sucias = await js(`document.querySelectorAll('table.hoja tr.sucia').length`);
  if (sucias !== 1) errores.push('La fila editada no quedó marcada como cambiada (' + sucias + ')');
  await clicTexto('Nueva fila'); await esperar(300);
  await escribir('.celda[data-col="montoUsdt"][data-fila="0"]', '10');
  await escribir('.celda[data-col="tasa"][data-fila="0"]', '950');
  await escribir('.celda[data-col="observaciones"][data-fila="0"]', 'fila desde la tabla');
  await esperar(300); await foto('23-tabla-editada');
  await clicTexto('Guardar cambios'); await esperarHasta(() => js(`document.body.innerText.includes('guardada')`), 20000); await esperar(1500);
  const filasDespues = await js(`document.querySelectorAll('table.hoja tbody tr').length`);
  if (filasDespues !== filasAntes + 1) errores.push('La fila nueva de la tabla no se guardó (' + filasAntes + ' -> ' + filasDespues + ')');
  if (await js(`document.querySelectorAll('table.hoja tr.sucia').length`) !== 0) errores.push('Quedaron filas sin guardar tras Guardar cambios');
  const tasaGuardada = await js(`[...document.querySelectorAll('table.hoja tbody tr')].map(tr => tr.querySelector('.celda[data-col="tasa"]').value).join('|')`);
  if (!tasaGuardada.includes('961,0000')) errores.push('La tasa editada no se conservó tras guardar: ' + tasaGuardada);
  console.log('tabla: filas ' + filasAntes + ' -> ' + filasDespues + ' · tasas ' + tasaGuardada);
  await foto('24-tabla-guardada');
  // Diferencial desde bancos (v1.6): leer el libro, confirmar una fila, guardar, categorías, reporte y PDF
  await clicTexto('Reportes'); await esperar(800);
  await clicTexto('Diferencial desde bancos'); await esperar(300);
  if (!await esperarHasta(() => js(`!document.body.innerText.includes('Leyendo')`), 60000)) errores.push('Diferencial: el libro de bancos no terminó de leerse');
  await esperar(500); await foto('25-diferencial');
  const filasDif = await js(`document.querySelectorAll('table.hoja tbody tr[data-clave]').length`);
  if (!filasDif) errores.push('Diferencial: no se ve ninguna operación del libro de bancos');
  await clicTexto('✓'); await esperar(400); await foto('26-diferencial-confirmada');
  if (await js(`document.querySelectorAll('table.hoja tr.sucia').length`) < 1) errores.push('Diferencial: la fila confirmada no quedó marcada como cambio pendiente');
  await clicTexto('Guardar');
  if (!await esperarHasta(() => js(`document.body.innerText.includes('guardada')`), 20000)) errores.push('Diferencial: no se confirmó el guardado de la decisión');
  await esperar(800);
  if (await js(`document.querySelectorAll('table.hoja tr.sucia').length`) !== 0) errores.push('Diferencial: quedaron filas sin guardar tras Guardar');
  await clicTexto('Efectivo $'); await esperar(400); await foto('28-diferencial-efectivo');
  await clicTexto('Todas'); await esperar(400);
  console.log('diferencial: ' + filasDif + ' filas · ' + await js(`(document.querySelector('.resumen-dif') || {}).innerText || ''`));
  await clicTexto('Reporte'); await esperar(800); await foto('27-diferencial-reporte');
  if (!/Diferencial cambiario/.test(await texto())) errores.push('Diferencial: no se pintó el reporte');
  const pdfDif = () => fs.readdirSync(CAPTURAS).filter(f => /^USDT-diferencial-.*\.pdf$/.test(f));
  pdfDif().forEach(f => fs.unlinkSync(path.join(CAPTURAS, f)));
  await clicTexto('Exportar a PDF');
  await esperarHasta(async () => pdfDif().length > 0, 20000); await esperar(500);
  if (!pdfDif().length) errores.push('Diferencial: no se generó el PDF'); else console.log('PDF diferencial:', pdfDif()[0], fs.statSync(path.join(CAPTURAS, pdfDif()[0])).size, 'bytes');
  // Reporte simple para la gerencia (v1.8): mismos datos, una tabla por motivo y su PDF
  await clicTexto('Reporte simple'); await esperar(800); await foto('29-diferencial-reporte-simple');
  const txtSimple = await texto();
  if (!/Utilidad general/i.test(txtSimple) || !/Por motivo/i.test(txtSimple)) errores.push('Diferencial: no se pintó el reporte simple');
  console.log('reporte simple: ' + await js(`[...document.querySelectorAll('.tarjeta.resaltada .dato')].map(d => d.innerText.replace(/\\s+/g, ' ')).join(' | ')`));
  const pdfSimple = () => fs.readdirSync(CAPTURAS).filter(f => /^USDT-diferencial-simple.*\.pdf$/.test(f));
  await clicTexto('Exportar a PDF');
  await esperarHasta(async () => pdfSimple().length > 0, 20000); await esperar(500);
  if (!pdfSimple().length) errores.push('Diferencial: no se generó el PDF del reporte simple'); else console.log('PDF reporte simple:', pdfSimple()[0], fs.statSync(path.join(CAPTURAS, pdfSimple()[0])).size, 'bytes');
  // Ayuda: burbuja al pasar el mouse y ventana al hacer clic
  await clicTexto('Inicio'); await esperar(800);
  await js(`(function(){const b=document.querySelector('.btn-ayuda'); b.dispatchEvent(new MouseEvent('mouseenter',{bubbles:true})); return true;})()`);
  await esperar(300); await foto('16-ayuda-burbuja');
  const hayBurbuja = await js(`!!document.querySelector('.burbuja-ayuda')`);
  await js(`(function(){const b=document.querySelector('.btn-ayuda'); b.dispatchEvent(new MouseEvent('mouseleave',{bubbles:true})); b.click(); return true;})()`);
  await esperar(300); await foto('17-ayuda-modal');
  const hayModal = await js(`!!document.querySelector('.modal .ayuda-modal')`);
  if (!hayModal) errores.push('La ayuda no abrió la ventana al hacer clic');
  console.log('ayuda: burbuja=' + hayBurbuja + ' modal=' + hayModal + ' botones=' + await js(`document.querySelectorAll('.btn-ayuda').length`));
  await js(`document.querySelector('.modal .cerrar').click()`); await esperar(200);
  // Reportes + PDF
  await clicTexto('Reportes'); await esperar(1000); await foto('14-reportes');
  await clicTexto('Todo'); await esperar(400);
  await clicTexto('Exportar a PDF'); await esperarHasta(() => js(`document.body.innerText.includes('Guardado en')`), 20000); await esperar(300);
  const pdfs = fs.readdirSync(CAPTURAS).filter(f => f.endsWith('.pdf') && !f.startsWith('USDT-diferencial-'));
  if (!pdfs.length || fs.statSync(path.join(CAPTURAS, pdfs[0])).size < 5000) errores.push('No se generó el PDF del reporte'); else console.log('PDF generado:', pdfs[0], fs.statSync(path.join(CAPTURAS, pdfs[0])).size, 'bytes');
  await clicTexto('Diferenciales'); await esperar(400); await foto('15-reportes-diferenciales');
  await clicTexto('Ventas'); await esperar(400);
  await clicTexto('Exportar a PDF'); await esperarHasta(() => js(`document.querySelectorAll('.toast').length > 0`), 20000); await esperar(300);
  // Ajustes
  await clicTexto('Ajustes'); await esperar(800); await foto('09-ajustes');
  // Bloqueo
  await clicTexto('Bloquear ahora'); await esperar(600); await foto('10-bloqueo');
  await pin('999999'); await esperar(300);
  t = await texto(); if (!/incorrecto/.test(t)) errores.push('No avisó PIN incorrecto');
  await pin('123456'); await esperar(2000);
  t = await texto(); if (!/Tasas del momento/i.test(t)) errores.push('No desbloqueó con el PIN correcto');
  await foto('11-desbloqueado');

  // Ventana angosta (teléfono)
  win.setSize(400, 820); await esperar(600); await foto('12-movil-inicio');
  await clic('nav .principal'); await esperar(1000); await foto('13-movil-registro');

  console.log(errores.length ? 'ERRORES:\n - ' + errores.join('\n - ') : 'PRUEBA UI OK sin errores de consola');
  app.exit(errores.length ? 1 : 0);
}

app.whenReady().then(() => main().catch(e => { console.error('FALLO:', e); app.exit(2); }));
