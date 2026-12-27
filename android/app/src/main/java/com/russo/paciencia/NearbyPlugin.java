package com.russo.paciencia;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.AdvertisingOptions;
import com.google.android.gms.nearby.connection.ConnectionInfo;
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback;
import com.google.android.gms.nearby.connection.ConnectionResolution;
import com.google.android.gms.nearby.connection.ConnectionsClient;
import com.google.android.gms.nearby.connection.ConnectionsStatusCodes;
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo;
import com.google.android.gms.nearby.connection.DiscoveryOptions;
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback;
import com.google.android.gms.nearby.connection.Payload;
import com.google.android.gms.nearby.connection.PayloadCallback;
import com.google.android.gms.nearby.connection.PayloadTransferUpdate;
import com.google.android.gms.nearby.connection.Strategy;

import java.util.ArrayList;
import java.text.Normalizer;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Transporte "perto": Nearby Connections (Bluetooth para achar, Wi-Fi direto para conversar). Sem internet e sem servidor.
 *
 * Este plugin é só um cano de bytes com porteiro. A segurança de verdade (pareamento, cifra, emojis) fica no JavaScript
 * (www/net/secure.js), que trata tudo que vem daqui como vindo de um desconhecido. O porteiro garante:
 *  - o anfitrião aceita no máximo maxPeers conexões (o jogo diz quantas; Speed = 1) e para de anunciar quando lota;
 *    numa mesa (group), volta a anunciar se alguém sair antes de a partida começar;
 *  - o convidado só aceita a conexão que ele mesmo pediu, nunca uma que chega;
 *  - só payloads BYTES de até MAX_BYTES, de quem está conectado; arquivo ou stream derruba a conexão;
 *  - nomes vindos de fora são limpos e cortados antes de chegarem à página.
 */
@CapacitorPlugin(
    name = "Nearby",
    permissions = {
        @Permission(alias = "bt31", strings = { Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN }),
        @Permission(alias = "wifi33", strings = { Manifest.permission.NEARBY_WIFI_DEVICES }),
        // Android 12+ ignora pedido de localização FINE sem COARSE junto
        @Permission(alias = "fine", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "coarse", strings = { Manifest.permission.ACCESS_COARSE_LOCATION })
    }
)
public class NearbyPlugin extends Plugin {

    private static final String SERVICE_ID = "com.russo.paciencia.mp1";
    private static final int MAX_BYTES = 4096;
    private static final int MAX_NAME = 24;
    private static final int MAX_FOUND = 32;
    private static final long PENDING_MS = 8000;       // conexão aceita que não completa nisso é derrubada
    private static final int MAX_PENDING = 4;           // conexões começando ao mesmo tempo; não ocupam vaga
    private static final int RATE_GROUP = 200;          // idem numa mesa: o baralho vai em muitas mensagens
    private static final int RATE_PER_SEC = 60;         // payloads por segundo de um aparelho antes de derrubar
    private static final Pattern B64URL = Pattern.compile("^[A-Za-z0-9_-]{1,5462}$");
    // controles, formatação, marcas combinantes (Zalgo) e caracteres "invisíveis" (preenchedores Hangul, braille vazio)
    private static final Pattern NAME_JUNK = Pattern.compile("[\\p{Cc}\\p{Cf}\\p{M}\\u2028\\u2029\\u115F\\u1160\\u3164\\uFFA0\\u2800]");

    private enum Mode { NONE, HOST, GUEST }

    private final Object lock = new Object();
    private ConnectionsClient client;
    private Mode mode = Mode.NONE;
    private int maxPeers = 1;
    /** mesa de várias pessoas: usa a estratégia em estrela para anunciar E procurar (quem usa estratégias diferentes não se acha) */
    private boolean group = false;
    /** a mesa aceita gente agora? */
    private boolean door = true;
    /** app na tela? Fora dela, o nome não fica no ar */
    private boolean front = true;
    private String myName = "Jogador";
    private boolean advertising = false;
    /** endpoint -> "pending" | "connected" */
    private final Map<String, String> peers = new HashMap<>();
    /** salas achadas, na ordem em que apareceram; cheia, a mais antiga sai (sem isso uma enxurrada inicial de falsas esconderia a real para sempre) */
    private final LinkedHashMap<String, String> found = new LinkedHashMap<>();
    /** muda a cada início/parada: resposta atrasada de uma tentativa velha não mexe na nova */
    private long gen = 0;
    /** endpoint -> número da tentativa pendente (o prazo velho não derruba uma tentativa nova do mesmo id) */
    private final Map<String, Long> pendingTok = new HashMap<>();
    private long tok = 0;
    private String guestTarget = null;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** endpoint -> [início da janela de 1 s, contagem] */
    private final Map<String, long[]> rate = new HashMap<>();

    @Override
    public void load() {
        client = Nearby.getConnectionsClient(getContext());
    }

    /* ---------------- permissões e rádios ---------------- */

    /** Permissões de execução que esta versão do Android exige para o Nearby. */
    private String[] aliasesForSdk() {
        int sdk = Build.VERSION.SDK_INT;
        if (sdk >= 33) return new String[] { "bt31", "wifi33" };
        if (sdk >= 31) return new String[] { "bt31", "fine" };   // "fine" pede FINE e COARSE juntos
        if (sdk >= 29) return new String[] { "fine" };
        return new String[] { "coarse" };
    }

    private List<String> permsForSdk() {
        List<String> out = new ArrayList<>();
        int sdk = Build.VERSION.SDK_INT;
        if (sdk >= 31) {
            out.add(Manifest.permission.BLUETOOTH_ADVERTISE);
            out.add(Manifest.permission.BLUETOOTH_CONNECT);
            out.add(Manifest.permission.BLUETOOTH_SCAN);
        }
        if (sdk >= 33) out.add(Manifest.permission.NEARBY_WIFI_DEVICES);
        else if (sdk >= 29) out.add(Manifest.permission.ACCESS_FINE_LOCATION);
        else out.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        return out;
    }

    private boolean hasAllPerms() {
        for (String p : permsForSdk()) {
            if (ContextCompat.checkSelfPermission(getContext(), p) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    private boolean bluetoothOn() {
        try {
            BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter a = bm == null ? null : bm.getAdapter();
            return a != null && a.isEnabled();
        } catch (SecurityException e) {
            return false;
        }
    }

    private boolean playServicesOk() {
        return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext()) == ConnectionResult.SUCCESS;
    }

    /** Até o Android 12L a busca por Bluetooth só acha aparelhos com a Localização do sistema ligada. */
    private boolean locationOk() {
        if (Build.VERSION.SDK_INT >= 33) return true;
        LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        return lm != null && LocationManagerCompat.isLocationEnabled(lm);
    }

    /** Código numérico do Nearby/Play Services para mostrar na tela (ex.: 8034 = falta permissão). -1 = desconhecido. */
    private static String codeOf(Exception e) {
        return "NB_" + (e instanceof ApiException ? ((ApiException) e).getStatusCode() : -1);
    }

    /** Diz à página o que falta: Play Services, permissão, Bluetooth, Localização (só Android antigo). */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("playServices", playServicesOk());
        r.put("permissions", hasAllPerms());
        r.put("bluetooth", bluetoothOn());
        r.put("location", locationOk());
        call.resolve(r);
    }

    @PluginMethod
    public void requestPerms(PluginCall call) {
        if (hasAllPerms()) {
            JSObject r = new JSObject();
            r.put("granted", true);
            call.resolve(r);
            return;
        }
        requestPermissionForAliases(aliasesForSdk(), call, "permsDone");
    }

    @PermissionCallback
    private void permsDone(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", hasAllPerms());
        call.resolve(r);
    }

    /** Pede para ligar o Bluetooth na própria tela do app (caixa do sistema). */
    @PluginMethod
    public void enableBluetooth(PluginCall call) {
        try {
            startActivityForResult(call, new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), "bluetoothDone");
        } catch (Exception e) {
            call.reject("não deu para pedir o Bluetooth", "SETTINGS");
        }
    }

    @ActivityCallback
    private void bluetoothDone(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject();
        r.put("enabled", result.getResultCode() == Activity.RESULT_OK || bluetoothOn());
        call.resolve(r);
    }

    /** Abre uma tela de ajustes: "app" (permissões do Paciência) ou "location". Nada além dessas duas. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent i = "location".equals(call.getString("screen"))
                ? new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
                : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("não abriu as configurações", "SETTINGS");
        }
    }

    /** Checagens comuns antes de anunciar ou procurar. Rejeita a chamada e devolve false se faltar algo. */
    private boolean ready(PluginCall call) {
        if (!playServicesOk()) { call.reject("Google Play Services indisponível", "NO_PLAY_SERVICES"); return false; }
        if (!hasAllPerms()) { call.reject("permissão negada", "NO_PERMISSION"); return false; }
        if (!bluetoothOn()) { call.reject("Bluetooth desligado", "BT_OFF"); return false; }
        return true;
    }

    /* ---------------- anfitrião ---------------- */

    @PluginMethod
    public void startHost(PluginCall call) {
        Integer mp = call.getInt("maxPeers");
        String name = clean(call.getString("name"));
        if (mp == null || mp < 1 || mp > 7) { call.reject("maxPeers inválido", "BAD_ARGS"); return; }
        if (!ready(call)) return;
        final long g;
        synchronized (lock) {
            stopAllLocked();
            mode = Mode.HOST;
            maxPeers = mp;
            group = Boolean.TRUE.equals(call.getBoolean("group", false));
            door = true;
            myName = name;
            g = gen;
        }
        client.startAdvertising(name, SERVICE_ID, lifecycle, advertisingOptions())
            .addOnSuccessListener(v -> {
                boolean stale;
                synchronized (lock) { stale = gen != g; if (!stale) advertising = true; }
                if (stale && idle()) client.stopAdvertising();      // parado enquanto começava: não fica no ar
                call.resolve();
            })
            .addOnFailureListener(e -> { synchronized (lock) { if (gen == g) mode = Mode.NONE; } call.reject("não deu para anunciar", codeOf(e)); });
    }

    private AdvertisingOptions advertisingOptions() {
        return new AdvertisingOptions.Builder().setStrategy(group ? Strategy.P2P_STAR : Strategy.P2P_POINT_TO_POINT).build();
    }

    /** Mesa: fecha a porta quando a partida começa e abre de novo se ela voltar para a sala. */
    @PluginMethod
    public void setDoor(PluginCall call) {
        boolean open = Boolean.TRUE.equals(call.getBoolean("open", false));
        boolean stopAdv = false;
        synchronized (lock) {
            if (mode != Mode.HOST || !group) { call.reject("não é uma mesa", "BAD_STATE"); return; }
            door = open;
            if (!open) { advertising = false; stopAdv = true; }      // para sempre que fecha: parar sem estar no ar não faz mal
        }
        if (stopAdv) client.stopAdvertising();
        if (open) readvertise();
        call.resolve();
    }

    /** Alguém saiu da sala da mesa: volta a anunciar, se há lugar e a porta está aberta. */
    private void readvertise() {
        final long g;
        final String name;
        synchronized (lock) {
            if (mode != Mode.HOST || !group || !door || !front || advertising || connected() >= maxPeers) return;
            advertising = true; g = gen; name = myName;
        }
        client.startAdvertising(name, SERVICE_ID, lifecycle, advertisingOptions())
            .addOnSuccessListener(v -> {
                boolean stale;
                synchronized (lock) { stale = gen != g || !advertising; }
                if (stale && idle()) client.stopAdvertising();
            })
            .addOnFailureListener(e -> { synchronized (lock) { if (gen != g) return; advertising = false; } main.postDelayed(this::readvertise, 3000); });
    }

    /** Nada no ar é desejado agora? Um sucesso atrasado de uma sala velha não pode parar o anúncio da nova. */
    private boolean idle() { synchronized (lock) { return mode != Mode.HOST || !advertising && (!door || connected() >= maxPeers || !front); } }

    /** Conexões completas. Chamar com o lock. */
    private int connected() { int n = 0; for (String s : peers.values()) if ("connected".equals(s)) n++; return n; }

    /* ---------------- convidado ---------------- */

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        String name = clean(call.getString("name"));
        if (!ready(call)) return;
        final long g;
        synchronized (lock) {
            stopAllLocked();
            mode = Mode.GUEST;
            group = Boolean.TRUE.equals(call.getBoolean("group", false));
            maxPeers = 1;
            myName = name;
            g = gen;
        }
        DiscoveryOptions opts = new DiscoveryOptions.Builder().setStrategy(group ? Strategy.P2P_STAR : Strategy.P2P_POINT_TO_POINT).build();
        client.startDiscovery(SERVICE_ID, discovery, opts)
            .addOnSuccessListener(v -> {
                boolean stale;
                synchronized (lock) { stale = gen != g; }
                if (stale) client.stopDiscovery();
                call.resolve();
            })
            .addOnFailureListener(e -> { synchronized (lock) { if (gen == g) mode = Mode.NONE; } call.reject("não deu para procurar", codeOf(e)); });
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String id = call.getString("id");
        String name;
        synchronized (lock) {
            if (mode != Mode.GUEST) { call.reject("não está procurando", "BAD_STATE"); return; }
            if (id == null || !found.containsKey(id)) { call.reject("sala desconhecida", "BAD_ARGS"); return; }
            if (guestTarget != null || !peers.isEmpty()) { call.reject("já conectando", "BAD_STATE"); return; }
            guestTarget = id;
            name = myName;
        }
        client.stopDiscovery();
        client.requestConnection(name, id, lifecycle)
            .addOnSuccessListener(v -> call.resolve())
            .addOnFailureListener(e -> { synchronized (lock) { guestTarget = null; } rediscover(); call.reject("conexão recusada", codeOf(e)); });
    }

    /** O pedido de conexão falhou: volta a procurar, esquecendo as salas de antes. */
    private void rediscover() {
        final long g;
        final List<String> old;
        final DiscoveryOptions opts;
        synchronized (lock) {
            if (mode != Mode.GUEST || !peers.isEmpty()) return;
            g = gen;
            old = new ArrayList<>(found.keySet());
            found.clear();
            opts = new DiscoveryOptions.Builder().setStrategy(group ? Strategy.P2P_STAR : Strategy.P2P_POINT_TO_POINT).build();
        }
        for (String id : old) {
            JSObject e = new JSObject();
            e.put("type", "lost"); e.put("id", id);
            notifyListeners("nearby", e);
        }
        client.startDiscovery(SERVICE_ID, discovery, opts).addOnSuccessListener(v -> {
            boolean stale;
            synchronized (lock) { stale = gen != g && mode != Mode.GUEST; }
            if (stale) client.stopDiscovery();
        });
    }

    /* ---------------- dados ---------------- */

    @PluginMethod
    public void send(PluginCall call) {
        String id = call.getString("id");
        String data = call.getString("data");
        if (id == null || data == null || !B64URL.matcher(data).matches()) { call.reject("dados inválidos", "BAD_ARGS"); return; }
        byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        } catch (IllegalArgumentException e) {
            call.reject("base64 inválido", "BAD_ARGS");
            return;
        }
        if (bytes.length == 0 || bytes.length > MAX_BYTES) { call.reject("tamanho inválido", "BAD_ARGS"); return; }
        synchronized (lock) {
            if (!"connected".equals(peers.get(id))) { call.reject("não conectado", "NOT_CONNECTED"); return; }
        }
        client.sendPayload(id, Payload.fromBytes(bytes))
            .addOnSuccessListener(v -> call.resolve())
            .addOnFailureListener(e -> call.reject("envio falhou", "SEND_FAILED"));
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        String id = call.getString("id");
        if (id == null) { call.reject("id", "BAD_ARGS"); return; }
        boolean known;
        synchronized (lock) { known = peers.containsKey(id); dropLocked(id); }
        if (known) { client.disconnectFromEndpoint(id); readvertise(); }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (lock) { stopAllLocked(); }
        call.resolve();
    }

    /** Para anúncio, busca e todas as conexões. Chamar com o lock. */
    private void stopAllLocked() {
        if (client != null) {
            client.stopAdvertising();
            client.stopDiscovery();
            client.stopAllEndpoints();
        }
        advertising = false;
        group = false;
        door = true;
        gen++;
        main.removeCallbacksAndMessages(null);
        rate.clear();
        pendingTok.clear();
        peers.clear();
        found.clear();
        guestTarget = null;
        mode = Mode.NONE;
    }

    /** Tira um endpoint de todos os registros. Chamar com o lock. */
    private void dropLocked(String id) {
        peers.remove(id);
        rate.remove(id);
        pendingTok.remove(id);
        if (id.equals(guestTarget)) guestTarget = null;
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (lock) { stopAllLocked(); }
    }

    @Override
    protected void handleOnStart() {
        synchronized (lock) { front = true; }
        readvertise();
    }

    /** App foi para segundo plano sem partida em andamento: para de anunciar/procurar (o nome não fica no ar). */
    @Override
    protected void handleOnStop() {
        boolean stopped = false;
        synchronized (lock) {
            front = false;
            if (mode != Mode.NONE && !peers.containsValue("connected")) { stopAllLocked(); stopped = true; }
            else if (mode == Mode.HOST) { advertising = false; client.stopAdvertising(); }      // mesa com gente: ela continua, só o nome sai do ar
        }
        if (stopped) {
            JSObject e = new JSObject();
            e.put("type", "stopped");
            notifyListeners("nearby", e);
        }
    }

    /* ---------------- callbacks do Nearby (thread principal) ---------------- */

    private final EndpointDiscoveryCallback discovery = new EndpointDiscoveryCallback() {
        @Override
        public void onEndpointFound(@NonNull String id, @NonNull DiscoveredEndpointInfo info) {
            if (!SERVICE_ID.equals(info.getServiceId())) return;
            String name = clean(info.getEndpointName());
            synchronized (lock) {
                if (mode != Mode.GUEST) return;
                if (!found.containsKey(id) && found.size() >= MAX_FOUND) {        // cheia: sai a mais antiga
                    Iterator<String> it = found.keySet().iterator();
                    String old = it.next(); it.remove();
                    JSObject gone = new JSObject();
                    gone.put("type", "lost"); gone.put("id", old);
                    notifyListeners("nearby", gone);
                }
                found.put(id, name);
            }
            JSObject e = new JSObject();
            e.put("type", "found"); e.put("id", id); e.put("name", name);
            notifyListeners("nearby", e);
        }

        @Override
        public void onEndpointLost(@NonNull String id) {
            synchronized (lock) { if (found.remove(id) == null) return; }
            JSObject e = new JSObject();
            e.put("type", "lost"); e.put("id", id);
            notifyListeners("nearby", e);
        }
    };

    private final ConnectionLifecycleCallback lifecycle = new ConnectionLifecycleCallback() {
        @Override
        public void onConnectionInitiated(@NonNull String id, @NonNull ConnectionInfo info) {
            boolean accept;
            String name = clean(info.getEndpointName());
            synchronized (lock) {
                if (mode == Mode.HOST) {
                    // anfitrião só recebe; e só até lotar
                    accept = door && info.isIncomingConnection() && !peers.containsKey(id) && connected() < maxPeers
                        && peers.size() - connected() < MAX_PENDING;
                } else if (mode == Mode.GUEST) {
                    // convidado só aceita a conexão que pediu
                    accept = !info.isIncomingConnection() && id.equals(guestTarget) && peers.isEmpty();
                } else {
                    accept = false;
                }
                if (accept) { peers.put(id, "pending"); pendingTok.put(id, ++tok); }
            }
            if (!accept) { client.rejectConnection(id); return; }
            final long myTok;
            synchronized (lock) { Long t = pendingTok.get(id); myTok = t == null ? -1 : t; }
            client.acceptConnection(id, payloads);
            // se não virar "connected" a tempo, libera a vaga (ninguém segura a sala só iniciando conexões)
            main.postDelayed(() -> {
                boolean drop;
                synchronized (lock) {
                    Long t = pendingTok.get(id);
                    drop = "pending".equals(peers.get(id)) && t != null && t == myTok;   // só o prazo DESTA tentativa
                    if (drop) dropLocked(id);
                }
                if (drop) {
                    client.disconnectFromEndpoint(id);
                    JSObject e = new JSObject();
                    e.put("type", "failed"); e.put("id", id);
                    notifyListeners("nearby", e);
                    readvertise();
                }
            }, PENDING_MS);
        }

        @Override
        public void onConnectionResult(@NonNull String id, @NonNull ConnectionResolution result) {
            boolean ok = result.getStatus().getStatusCode() == ConnectionsStatusCodes.STATUS_OK;
            boolean stopAdv = false;
            boolean extra = false;
            synchronized (lock) {
                if (!"pending".equals(peers.get(id))) return;
                // a vaga é de quem completa primeiro
                extra = ok && mode == Mode.HOST && (connected() >= maxPeers || !door);
                if (!ok || extra) dropLocked(id);
                else {
                    pendingTok.remove(id);
                    peers.put(id, "connected");
                    if (mode == Mode.HOST && connected() >= maxPeers && advertising) { advertising = false; stopAdv = true; }
                }
            }
            if (extra) { client.disconnectFromEndpoint(id); return; }
            if (stopAdv) client.stopAdvertising();
            if (!ok) readvertise();
            JSObject e = new JSObject();
            e.put("type", ok ? "connected" : "failed"); e.put("id", id);
            notifyListeners("nearby", e);
        }

        @Override
        public void onDisconnected(@NonNull String id) {
            synchronized (lock) {
                boolean known = peers.containsKey(id);
                dropLocked(id);
                if (!known) return;
            }
            readvertise();
            JSObject e = new JSObject();
            e.put("type", "disconnected"); e.put("id", id);
            notifyListeners("nearby", e);
        }
    };

    private final PayloadCallback payloads = new PayloadCallback() {
        @Override
        public void onPayloadReceived(@NonNull String id, @NonNull Payload p) {
            boolean connected, flood = false;
            synchronized (lock) {
                connected = "connected".equals(peers.get(id));
                long now = SystemClock.elapsedRealtime();
                long[] w = rate.get(id);
                if (w == null || now - w[0] >= 1000) { w = new long[] { now, 0 }; rate.put(id, w); }
                if (++w[1] > (group ? RATE_GROUP : RATE_PER_SEC)) flood = true;
            }
            byte[] b = p.getType() == Payload.Type.BYTES ? p.asBytes() : null;
            if (flood || !connected || b == null || b.length == 0 || b.length > MAX_BYTES) {
                // arquivo, stream, vazio, grande demais ou de quem não está conectado: derruba
                if (p.getType() != Payload.Type.BYTES) client.cancelPayload(p.getId());
                synchronized (lock) { dropLocked(id); }
                client.disconnectFromEndpoint(id);
                JSObject e = new JSObject();
                e.put("type", "disconnected"); e.put("id", id);
                notifyListeners("nearby", e);
                readvertise();
                return;
            }
            JSObject e = new JSObject();
            e.put("type", "data"); e.put("id", id);
            e.put("data", Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING));
            notifyListeners("nearby", e);
        }

        @Override
        public void onPayloadTransferUpdate(@NonNull String id, @NonNull PayloadTransferUpdate u) { /* BYTES chega inteiro */ }
    };

    /** Nome vindo de fora (ou da página): sem caracteres de controle/formatação, no máximo MAX_NAME pontos de código. */
    static String clean(String s) {
        if (s == null) return "Jogador";
        String t = NAME_JUNK.matcher(Normalizer.normalize(s, Normalizer.Form.NFC)).replaceAll("").trim();
        int cps = t.codePointCount(0, t.length());
        if (cps > MAX_NAME) t = t.substring(0, t.offsetByCodePoints(0, MAX_NAME));
        return t.isEmpty() ? "Jogador" : t;
    }
}
