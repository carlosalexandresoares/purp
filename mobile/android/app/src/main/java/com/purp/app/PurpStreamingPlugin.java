package com.purp.app;

import android.annotation.SuppressLint;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.UserAgentMetadata;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

// Netflix, Crunchyroll, HBO Max e Prime Video no "assistir junto". Abre o site oficial numa
// segunda WebView por cima do palco da sala (ou na tela toda, para entrar na conta e escolher).
// A pessoa digita a senha direto no site: o Purp só troca com ele o estado do player,
// pelo arquivo streaming-driver.js.
@CapacitorPlugin(name = "PurpStreaming")
public class PurpStreamingPlugin extends Plugin {
    private static final List<String> DOMAINS = Arrays.asList(
        "netflix.com", "crunchyroll.com", "hbomax.com", "max.com", "primevideo.com");

    private FrameLayout root;
    private LinearLayout bar;
    private WebView web;
    private Button expandButton;
    private View tapLayer;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private OnBackPressedCallback back;
    private boolean expanded;
    private boolean docked;
    private boolean mini;
    private int[] rect = { 0, 0, 0, 0 };
    private String order = "{\"role\":\"idle\"}";
    private int nextFrame = 1;
    // Um canal por quadro da página: o player pode estar num quadro interno.
    private final Map<JavaScriptReplyProxy, Integer> frames = new LinkedHashMap<>();

    private static boolean allowed(Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null) return false;
        String host = uri.getHost().toLowerCase(java.util.Locale.ROOT);
        for (String domain : DOMAINS) if (host.equals(domain) || host.endsWith("." + domain)) return true;
        return false;
    }

    private int px(double css) { return (int) Math.round(css * getContext().getResources().getDisplayMetrics().density); }

    @PluginMethod
    public void open(PluginCall call) {
        String address = call.getString("url", "");
        if (!allowed(Uri.parse(address))) { call.reject("Endereço não permitido."); return; }
        getActivity().runOnUiThread(() -> {
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
                || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                call.reject("Atualize o \"Android System WebView\" e o Chrome na Play Store para usar este serviço.");
                return;
            }
            try {
                if (web == null) { build(); setExpanded(true); }
                order = "{\"role\":\"idle\"}";
                web.loadUrl(address);
                call.resolve();
            } catch (Exception error) {
                destroy();
                call.reject("Não foi possível abrir o serviço neste aparelho.");
            }
        });
    }

    @PluginMethod
    public void sync(PluginCall call) {
        String next = call.getString("order", "{}");
        getActivity().runOnUiThread(() -> {
            order = next;
            for (JavaScriptReplyProxy frame : frames.keySet()) send(frame);
        });
        call.resolve();
    }

    @PluginMethod
    public void setRect(PluginCall call) {
        double x = call.getDouble("x", 0.0), y = call.getDouble("y", 0.0);
        double width = call.getDouble("width", 0.0), height = call.getDouble("height", 0.0);
        boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", false));
        boolean small = Boolean.TRUE.equals(call.getBoolean("mini", false));
        getActivity().runOnUiThread(() -> {
            rect = new int[] { px(x), px(y), px(width), px(height) };
            docked = visible;
            mini = small;
            layout();
        });
        call.resolve();
    }

    @PluginMethod
    public void expand(PluginCall call) {
        getActivity().runOnUiThread(() -> { if (web != null) setExpanded(true); });
        call.resolve();
    }

    @PluginMethod
    public void close(PluginCall call) {
        getActivity().runOnUiThread(this::destroy);
        call.resolve();
    }

    private void send(JavaScriptReplyProxy frame) {
        try { frame.postMessage(order); } catch (Exception ignored) { /* O quadro já saiu da página. */ }
    }

    private String driver() throws IOException {
        try (InputStream input = getContext().getAssets().open("public/script/streaming-driver.js");
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int size;
            while ((size = input.read(buffer)) > 0) output.write(buffer, 0, size);
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private Button button(String text, View.OnClickListener listener) {
        Button button = new Button(getContext());
        button.setText(text);
        button.setAllCaps(false);
        button.setTextColor(Color.WHITE);
        button.setBackgroundColor(Color.TRANSPARENT);
        button.setOnClickListener(listener);
        return button;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void build() throws IOException {
        root = new FrameLayout(getContext());
        root.setBackgroundColor(Color.BLACK);
        root.setClickable(true);

        web = new WebView(getContext());
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        desktopSite(settings);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        Set<String> origins = new HashSet<>();
        for (String domain : DOMAINS) { origins.add("https://" + domain); origins.add("https://*." + domain); }
        WebViewCompat.addWebMessageListener(web, "purpStreamBridge", origins, (view, message, origin, mainFrame, reply) -> {
            if (view != web || message.getData() == null) return;
            Integer frame = frames.get(reply);
            if (frame == null) {
                frame = nextFrame++;
                frames.put(reply, frame);
                send(reply);
            }
            JSObject data = new JSObject();
            data.put("state", message.getData());
            data.put("frame", frame);
            notifyListeners("state", data);
        });
        WebViewCompat.addDocumentStartJavaScript(web, driver(), origins);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Os sites tentam abrir o próprio app (intent:, nflx:...): fica no navegador.
                return !"https".equals(request.getUrl().getScheme());
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap icon) { frames.clear(); }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                destroy();
                notifyListeners("closed", new JSObject());
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                // Só o vídeo protegido (Widevine); câmera e microfone nunca.
                boolean protectedMedia = Arrays.asList(request.getResources())
                    .contains(PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID);
                if (protectedMedia && allowed(request.getOrigin()))
                    request.grant(new String[] { PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID });
                else request.deny();
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreen != null) { callback.onCustomViewHidden(); return; }
                fullscreen = view;
                fullscreenCallback = callback;
                view.setBackgroundColor(Color.BLACK);
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                systemBars(false);
                layout();
            }

            @Override
            public void onHideCustomView() { leaveFullscreen(); }
        });

        bar = new LinearLayout(getContext());
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.rgb(20, 24, 42));
        bar.addView(button("‹ Voltar ao chat", view -> setExpanded(false)), new LinearLayout.LayoutParams(0, -1, 1));
        bar.addView(button("Fechar", view -> { destroy(); notifyListeners("closed", new JSObject()); }),
            new LinearLayout.LayoutParams(-2, -1));

        expandButton = button("⛶", view -> setExpanded(true));
        expandButton.setContentDescription("Ampliar");
        expandButton.setBackgroundColor(Color.argb(150, 0, 0, 0));
        tapLayer = new View(getContext());
        tapLayer.setContentDescription("Voltar ao chat");
        tapLayer.setOnClickListener(view -> notifyListeners("tap", new JSObject()));

        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        root.addView(bar, new FrameLayout.LayoutParams(-1, px(48), Gravity.TOP));
        root.addView(expandButton, new FrameLayout.LayoutParams(px(44), px(40), Gravity.TOP | Gravity.END));
        root.addView(tapLayer, new FrameLayout.LayoutParams(-1, -1));
        ((ViewGroup) getBridge().getWebView().getParent()).addView(root, new ViewGroup.LayoutParams(-1, -1));

        back = new OnBackPressedCallback(false) {
            @Override
            public void handleOnBackPressed() {
                if (fullscreen != null) leaveFullscreen();
                else if (web != null && web.canGoBack()) web.goBack();
                else setExpanded(false);
            }
        };
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), back);
    }

    // Igual a "Site para computador" do Chrome: a versão de celular desses sites só manda instalar o app.
    private void desktopSite(WebSettings settings) {
        String agent = settings.getUserAgentString()
            .replaceFirst("\\([^)]*\\)", "(X11; Linux x86_64)")
            .replace("Version/4.0 ", "").replace(" Mobile", "");
        settings.setUserAgentString(agent);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) {
            UserAgentMetadata current = WebSettingsCompat.getUserAgentMetadata(settings);
            WebSettingsCompat.setUserAgentMetadata(settings, new UserAgentMetadata.Builder(current)
                .setMobile(false).setPlatform("Linux").setPlatformVersion("").setModel("").build());
        }
    }

    private void systemBars(boolean show) {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getActivity().getWindow(), root == null ? getBridge().getWebView() : root);
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (show) controller.show(WindowInsetsCompat.Type.systemBars());
        else controller.hide(WindowInsetsCompat.Type.systemBars());
        getActivity().setRequestedOrientation(show ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
    }

    private void leaveFullscreen() {
        if (fullscreen == null) return;
        root.removeView(fullscreen);
        fullscreen = null;
        if (fullscreenCallback != null) fullscreenCallback.onCustomViewHidden();
        fullscreenCallback = null;
        systemBars(true);
        layout();
    }

    private void setExpanded(boolean value) {
        expanded = value;
        layout();
    }

    private void layout() {
        if (root == null) return;
        boolean full = fullscreen != null;
        boolean pip = android.os.Build.VERSION.SDK_INT >= 24 && getActivity().isInPictureInPictureMode();
        boolean cover = expanded || full || pip;
        root.setVisibility(cover || docked ? View.VISIBLE : View.INVISIBLE);
        ViewGroup.LayoutParams size = root.getLayoutParams();
        size.width = cover ? -1 : Math.max(1, rect[2]);
        size.height = cover ? -1 : Math.max(1, rect[3]);
        root.setLayoutParams(size);
        View page = getBridge().getWebView();
        root.setX(cover ? 0 : page.getX() + rect[0]);
        root.setY(cover ? 0 : page.getY() + rect[1]);
        boolean showBar = expanded && !full && !pip;
        bar.setVisibility(showBar ? View.VISIBLE : View.GONE);
        FrameLayout.LayoutParams inner = (FrameLayout.LayoutParams) web.getLayoutParams();
        inner.topMargin = showBar ? px(48) : 0;
        web.setLayoutParams(inner);
        expandButton.setVisibility(!cover && !mini ? View.VISIBLE : View.GONE);
        tapLayer.setVisibility(!cover && mini ? View.VISIBLE : View.GONE);
        back.setEnabled(cover && !pip);
        root.bringToFront();
        if (full) fullscreen.bringToFront();
    }

    // Entrar e sair da janela flutuante do Android muda o que aparece por cima do vídeo.
    void pipChanged() { if (root != null) root.post(this::layout); }

    private void destroy() {
        if (root == null) return;
        leaveFullscreen();
        if (back != null) back.remove();
        ((ViewGroup) root.getParent()).removeView(root);
        if (web != null) { web.stopLoading(); web.destroy(); }
        CookieManager.getInstance().flush();
        frames.clear();
        root = null; web = null; bar = null; expandButton = null; tapLayer = null; back = null;
        expanded = false; docked = false; mini = false;
    }

    @Override
    protected void handleOnStart() { if (web != null) web.onResume(); }

    @Override
    protected void handleOnStop() {
        // App fora da tela sem janela flutuante: o vídeo para, em vez de tocar escondido.
        if (web != null) web.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void handleOnDestroy() { destroy(); }
}
