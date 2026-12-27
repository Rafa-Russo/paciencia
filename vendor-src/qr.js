/* QR do link de amizade. */
import qrcode from 'qrcode-generator';
/** Matriz do código: linhas de booleanos. */
export function matrix(text) { const q = qrcode(0, 'L'); q.addData(text); q.make(); const n = q.getModuleCount(); return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => q.isDark(y, x))); }
