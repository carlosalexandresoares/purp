package com.purp.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Janela flutuante do Android (como a do YouTube): a página avisa quando há
// vídeo da live na tela e o app vira uma janelinha ao sair dele.
@CapacitorPlugin(name = "PurpPip")
public class PurpPipPlugin extends Plugin {
    @PluginMethod
    public void setAvailable(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (getActivity() instanceof MainActivity) {
            MainActivity activity = (MainActivity) getActivity();
            activity.runOnUiThread(() -> activity.setPipAvailable(enabled));
        }
        call.resolve();
    }

    void notifyChange(boolean active, boolean dismissed) {
        JSObject data = new JSObject();
        data.put("active", active);
        data.put("dismissed", dismissed);
        notifyListeners("change", data, true);
    }
}
