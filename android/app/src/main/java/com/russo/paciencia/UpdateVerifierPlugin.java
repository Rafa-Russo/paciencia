package com.russo.paciencia;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Confere o APK de atualização antes de abrir o instalador do Android. Tudo precisa bater:
 *  1. o arquivo está dentro da pasta de cache do próprio app (nada de ler caminhos arbitrários);
 *  2. o SHA-256 do arquivo é igual ao informado pela release do GitHub;
 *  3. o pacote é este mesmo app (com.russo.paciencia);
 *  4. a versão (versionCode) é maior que a instalada;
 *  5. o certificado de assinatura é o mesmo do app instalado.
 *
 * O Android já recusa atualizar com assinatura diferente, mas um APK de OUTRO pacote seria instalado como um app
 * separado sem aviso nenhum. Conferir tudo aqui também dá uma mensagem clara em vez de um erro do instalador.
 */
@CapacitorPlugin(name = "UpdateVerifier")
public class UpdateVerifierPlugin extends Plugin {

    private static final Pattern HEX64 = Pattern.compile("^[0-9a-f]{64}$");
    private static final long MAX_APK = 200L * 1024 * 1024;

    @PluginMethod
    public void verify(PluginCall call) {
        String path = call.getString("path");
        String expected = call.getString("sha256");
        if (path == null || expected == null) { call.reject("parâmetros faltando", "BAD_ARGS"); return; }
        expected = expected.toLowerCase(Locale.ROOT);
        if (!HEX64.matcher(expected).matches()) { call.reject("hash esperado inválido", "BAD_ARGS"); return; }
        if (path.startsWith("file://")) path = path.substring(7);

        File apk;
        try {
            apk = new File(path).getCanonicalFile();
            File cache = getContext().getCacheDir().getCanonicalFile();
            if (!apk.getPath().startsWith(cache.getPath() + File.separator)) { call.reject("arquivo fora da pasta do app", "BAD_PATH"); return; }
        } catch (IOException e) {
            call.reject("caminho inválido", "BAD_PATH");
            return;
        }
        if (!apk.isFile() || apk.length() == 0 || apk.length() > MAX_APK) { call.reject("arquivo ausente ou com tamanho inválido", "BAD_FILE"); return; }

        // 2. hash do arquivo
        String actual;
        try {
            actual = sha256Hex(apk);
        } catch (IOException | NoSuchAlgorithmException e) {
            call.reject("não deu para ler o arquivo", "READ_FAILED");
            return;
        }
        if (!MessageDigest.isEqual(actual.getBytes(), expected.getBytes())) { call.reject("hash do arquivo não confere", "HASH_MISMATCH"); return; }

        // 3-5. pacote, versão e assinatura
        PackageManager pm = getContext().getPackageManager();
        String me = getContext().getPackageName();
        PackageInfo upd, cur;
        try {
            upd = archiveInfo(pm, apk.getPath());
            cur = installedInfo(pm, me);
        } catch (Exception e) {
            call.reject("não deu para ler o pacote", "BAD_PACKAGE");
            return;
        }
        if (upd == null || cur == null) { call.reject("não deu para ler o pacote", "BAD_PACKAGE"); return; }
        if (!me.equals(upd.packageName)) { call.reject("o APK é de outro app", "WRONG_PACKAGE"); return; }
        if (versionCode(upd) <= versionCode(cur)) { call.reject("a versão baixada não é mais nova", "NOT_NEWER"); return; }
        Set<String> mine = certDigests(signatures(cur)), theirs = certDigests(signatures(upd));
        if (mine.isEmpty() || theirs.isEmpty() || !mine.equals(theirs)) { call.reject("assinatura diferente da do app instalado", "WRONG_SIGNER"); return; }

        JSObject r = new JSObject();
        r.put("ok", true);
        r.put("versionName", upd.versionName);
        call.resolve(r);
    }

    private static String sha256Hex(File f) throws IOException, NoSuchAlgorithmException {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[64 * 1024];
        try (InputStream in = new FileInputStream(f)) {
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return hex(md.digest());
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x & 0xff));
        return sb.toString();
    }

    @SuppressWarnings("deprecation")
    private static PackageInfo archiveInfo(PackageManager pm, String path) {
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        return pm.getPackageArchiveInfo(path, flags);
    }

    @SuppressWarnings("deprecation")
    private static PackageInfo installedInfo(PackageManager pm, String pkg) throws PackageManager.NameNotFoundException {
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        return pm.getPackageInfo(pkg, flags);
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo p) {
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }

    /** Assinantes ATUAIS do APK (sem o histórico de rotação de chave). Com mais de um, todos precisam bater. */
    @SuppressWarnings("deprecation")
    private static Signature[] signatures(PackageInfo p) {
        if (Build.VERSION.SDK_INT >= 28) {
            if (p.signingInfo == null) return new Signature[0];
            Signature[] s = p.signingInfo.getApkContentsSigners();
            return s == null ? new Signature[0] : s;
        }
        return p.signatures == null ? new Signature[0] : p.signatures;
    }

    /** SHA-256 de cada certificado. */
    private static Set<String> certDigests(Signature[] sigs) {
        Set<String> out = new HashSet<>();
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            for (Signature s : sigs) out.add(hex(md.digest(s.toByteArray())));
        } catch (NoSuchAlgorithmException e) {
            out.clear();
        }
        return out;
    }
}
