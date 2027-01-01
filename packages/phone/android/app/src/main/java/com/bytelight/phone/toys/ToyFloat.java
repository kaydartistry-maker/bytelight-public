// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.PixelFormat;
import android.os.Build;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;

/**
 * The same pill over other apps. Needs "Appear on top"; without it the toy stops
 * when she leaves. It names nobody: other people may see this screen.
 */
final class ToyFloat implements ToyPillView.Owner {
    private static final String TAG = "BytelightToys";
    private static final float FIRST_X = 0f;
    private static final float FIRST_Y = 0.16f;

    private final Context context;
    private final WindowManager windows;
    private final SharedPreferences store;
    private ToyPillView pill;
    private WindowManager.LayoutParams where;
    private boolean dragging = false;

    ToyFloat(Context context) {
        this.context = context;
        this.windows = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
        this.store = ToyHub.get(context).store();
    }

    static boolean allowed(Context context) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context);
    }

    /** True only when it is really up. */
    boolean show() {
        if (pill != null) { refresh(); return true; }
        if (windows == null || !allowed(context)) return false;
        where = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT);
        where.gravity = Gravity.TOP | Gravity.LEFT;
        ToyPillView next = new ToyPillView(context, this);
        next.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED);
        place(next.getMeasuredWidth(), next.getMeasuredHeight());
        try {
            windows.addView(next, where);
            pill = next;
        } catch (RuntimeException refused) {
            Log.e(TAG, "Android would not show the floating STOP", refused);
            return false;
        }
        refresh();
        // Measured for real, and again after a turn of the phone.
        next.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> v.post(this::settle));
        return true;
    }

    void hide() {
        if (pill == null) return;
        try {
            windows.removeView(pill);
        } catch (RuntimeException gone) {
            Log.e(TAG, "The floating STOP was already gone");
        }
        pill = null;
    }

    /** The phone was turned. */
    void turned() { if (pill != null) pill.post(this::settle); }

    private void refresh() {
        ToyGuard guard = ToyHub.get(context).guard();
        pill.wear(ToyLook.kept(store));
        // Over other apps it only says whose turn it is, and nothing about a toy.
        ToyGuard.Grant grant = guard.grant();
        pill.show(guard, grant == null || grant.name == null ? "" : grant.name);
    }

    private void settle() {
        if (pill == null || dragging) return;
        int x = where.x, y = where.y;
        place(pill.getWidth(), pill.getHeight());
        if (where.x != x || where.y != y) move();
    }

    private void place(int wide, int high) {
        DisplayMetrics screen = context.getResources().getDisplayMetrics();
        where.x = PillPlace.at(store.getFloat("floatX", FIRST_X), screen.widthPixels, wide, screen.widthPixels, margin());
        where.y = PillPlace.at(store.getFloat("floatY", FIRST_Y), screen.heightPixels, high, screen.heightPixels, margin());
    }

    private void move() {
        try {
            windows.updateViewLayout(pill, where);
        } catch (RuntimeException gone) {
            Log.e(TAG, "The floating STOP could not be moved");
        }
    }

    @Override public void pressedStop() { ToyHub.get(context).pressedStop(); }

    @Override
    public void movedBy(int dx, int dy) {
        if (pill == null) return;
        dragging = true;
        DisplayMetrics screen = context.getResources().getDisplayMetrics();
        where.x = PillPlace.inside(where.x + dx, pill.getWidth(), screen.widthPixels, margin());
        where.y = PillPlace.inside(where.y + dy, pill.getHeight(), screen.heightPixels, margin());
        move();
    }

    @Override
    public void letGo() {
        dragging = false;
        if (pill == null) return;
        DisplayMetrics screen = context.getResources().getDisplayMetrics();
        store.edit()
            .putFloat("floatX", PillPlace.share(where.x, screen.widthPixels, pill.getWidth(), margin()))
            .putFloat("floatY", PillPlace.share(where.y, screen.heightPixels, pill.getHeight(), margin()))
            .apply();
    }

    private int margin() { return Math.round(8 * context.getResources().getDisplayMetrics().density); }
}
