package mr.nataiji.app;

import android.content.Context;
import android.util.AttributeSet;
import com.getcapacitor.CapacitorWebView;

/** Lets MainActivity install the offline client before Capacitor's initial navigation. */
public final class NataijiWebView extends CapacitorWebView {
    private boolean firstNavigation = true;

    public NataijiWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    public void loadUrl(String url) {
        if (firstNavigation) {
            firstNavigation = false;
            post(() -> super.loadUrl(url));
        } else {
            super.loadUrl(url);
        }
    }
}
