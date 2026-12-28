package com.meshlink.chat;

import android.app.Activity;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.*;
import java.util.UUID;

/** Starts the MeshLink engine inside the app and shows its chat screen. */
public class MainActivity extends Activity {
    static { System.loadLibrary("c++_shared"); System.loadLibrary("node"); System.loadLibrary("meshlink"); }
    public static native int startNode(String[] args, String[] env);

    private static boolean started = false;
    private static String key;
    private WifiManager.MulticastLock lock;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
        lock = wifi.createMulticastLock("meshlink");
        lock.acquire();   // lets the phone hear other devices on the same Wi-Fi

        final WebView web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) { Log.i("MeshLink", "page:" + v.getTitle()); }
        });
        web.setFitsSystemWindows(true);
        setContentView(web);

        final File portFile = new File(getFilesDir(), "port.txt");
        if (!started) {
            started = true;
            key = UUID.randomUUID().toString();
            portFile.delete();
            final File script = new File(getFilesDir(), "meshlink.js");
            try (InputStream in = getAssets().open("meshlink.js"); OutputStream out = new FileOutputStream(script)) {
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            } catch (IOException e) { throw new RuntimeException(e); }
            new Thread(null, () -> startNode(
                new String[]{"node", script.getAbsolutePath(), "--no-open"},
                new String[]{"MESHLINK_HOME", new File(getFilesDir(), "data").getAbsolutePath(),
                             "MESHLINK_PORT_FILE", portFile.getAbsolutePath(), "MESHLINK_PAGE_KEY", key}),
                "node", 8 * 1024 * 1024).start();
        }
        new Thread(() -> {
            for (int i = 0; i < 300; i++) {
                try (BufferedReader r = new BufferedReader(new FileReader(portFile))) {
                    final int port = Integer.parseInt(r.readLine().trim());
                    runOnUiThread(() -> web.loadUrl("http://127.0.0.1:" + port + "/?k=" + key));
                    return;
                } catch (Exception notReady) {
                    try { Thread.sleep(200); } catch (InterruptedException e) { return; }
                }
            }
        }).start();
    }

    @Override public void onBackPressed() { moveTaskToBack(true); }
    @Override protected void onDestroy() { if (lock != null && lock.isHeld()) lock.release(); super.onDestroy(); }
}
