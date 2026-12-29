package com.russo.paciencia;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // plugins do próprio app precisam ser registrados antes do super.onCreate
        registerPlugin(NearbyPlugin.class);
        registerPlugin(UpdateVerifierPlugin.class);
        super.onCreate(savedInstanceState);
        // o WebView multiplica todo texto pelo tamanho de letra do celular; as cartas e as mesas têm medidas fixas
        // e o número estourava a carta. 100 = o tamanho desenhado no CSS, em qualquer celular
        // (sem WebView no aparelho não há bridge, e o Capacitor mostra o próprio aviso)
        if (getBridge() != null) getBridge().getWebView().getSettings().setTextZoom(100);
    }
}
