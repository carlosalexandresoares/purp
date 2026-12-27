package com.purp.app;

import android.app.PictureInPictureParams;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {
    private boolean pipAvailable = false;
    // Entre entrar na janela flutuante e voltar ao app. Se o app parar nesse meio
    // tempo, a pessoa fechou a janelinha (e o vídeo não deve continuar tocando escondido).
    private boolean inPipSession = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PurpUpdatePlugin.class);
        registerPlugin(PurpScreenSharePlugin.class);
        registerPlugin(PurpPipPlugin.class);
        registerPlugin(PurpStreamingPlugin.class);
        super.onCreate(savedInstanceState);
        keepContentClearOfSystemBars();
    }

    @Override
    public void onStart() {
        super.onStart();
        keepContentClearOfSystemBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        inPipSession = false;
    }

    @Override
    public void onStop() {
        if (inPipSession) {
            inPipSession = false;
            notifyPip(false, true);
        }
        super.onStop();
    }

    private boolean pipSupported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private PictureInPictureParams pipParams() {
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(16, 9));
        // Android 12+: entra sozinho e com animação ao ir para a tela inicial.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setAutoEnterEnabled(pipAvailable);
        return builder.build();
    }

    void setPipAvailable(boolean enabled) {
        pipAvailable = enabled;
        if (!pipSupported()) return;
        try { setPictureInPictureParams(pipParams()); } catch (Exception ignored) { /* Aparelho sem janela flutuante. */ }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (!pipAvailable || !pipSupported() || Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return;
        if (isInPictureInPictureMode()) return;
        try { enterPictureInPictureMode(pipParams()); } catch (Exception ignored) { /* Janela flutuante desativada nas configurações. */ }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean active, Configuration newConfig) {
        super.onPictureInPictureModeChanged(active, newConfig);
        if (active) inPipSession = true;
        notifyPip(active, false);
        PluginHandle streaming = getBridge() == null ? null : getBridge().getPlugin("PurpStreaming");
        if (streaming != null && streaming.getInstance() instanceof PurpStreamingPlugin) {
            ((PurpStreamingPlugin) streaming.getInstance()).pipChanged();
        }
    }

    private void notifyPip(boolean active, boolean dismissed) {
        if (getBridge() == null) return;
        PluginHandle handle = getBridge().getPlugin("PurpPip");
        if (handle != null && handle.getInstance() instanceof PurpPipPlugin) {
            ((PurpPipPlugin) handle.getInstance()).notifyChange(active, dismissed);
        }
    }

    // No Android 15+ o app é desenhado atrás da barra de status e da barra de gestos.
    // O Capacitor só desvia delas se cada página tratar a área segura; aqui o próprio
    // Android afasta o app inteiro das barras (e do teclado), em todas as telas e janelas.
    // Substitui o tratamento do plugin SystemBars, que é registrado durante super.onCreate.
    private void keepContentClearOfSystemBars() {
        View decor = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decor, (view, insets) -> {
            // Na janela flutuante não há barras: o vídeo ocupa a janelinha toda.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode()) {
                view.setPadding(0, 0, 0, 0);
                return insets;
            }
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
