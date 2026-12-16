package com.purp.app;

import android.os.Bundle;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PurpUpdatePlugin.class);
        registerPlugin(PurpScreenSharePlugin.class);
        super.onCreate(savedInstanceState);
        keepContentClearOfSystemBars();
    }

    @Override
    public void onStart() {
        super.onStart();
        keepContentClearOfSystemBars();
    }

    // No Android 15+ o app é desenhado atrás da barra de status e da barra de gestos.
    // O Capacitor só desvia delas se cada página tratar a área segura; aqui o próprio
    // Android afasta o app inteiro das barras (e do teclado), em todas as telas e janelas.
    // Substitui o tratamento do plugin SystemBars, que é registrado durante super.onCreate.
    private void keepContentClearOfSystemBars() {
        View decor = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decor, (view, insets) -> {
            int bars = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
            Insets system = insets.getInsets(bars);
            Insets keyboard = insets.getInsets(WindowInsetsCompat.Type.ime());
            view.setPadding(system.left, system.top, system.right, Math.max(system.bottom, keyboard.bottom));
            // As barras já foram descontadas: a página recebe área segura zero (sem espaço em dobro).
            return new WindowInsetsCompat.Builder(insets).setInsets(bars, Insets.NONE).build();
        });
        ViewCompat.requestApplyInsets(decor);
    }
}
