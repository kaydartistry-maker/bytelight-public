// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.app.Activity;
import android.content.SharedPreferences;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

/**
 * STOP inside the app. Android draws it over the page, on every screen, where
 * she last put it. The page takes no part in it, so it works when the page is
 * frozen, blank or cannot reach the house.
 */
public final class ToyPill implements ToyHub.Watcher, ToyPillView.Owner {
    /** Until she moves it: on the right, under the top of the page, clear of the message box. */
    private static final float FIRST_X = 1f;
    private static final float FIRST_Y = 0.12f;

    private final Activity activity;
    private final SharedPreferences store;
    private final FrameLayout root;
    private final ToyPillView pill;
    private final View.OnLayoutChangeListener settle = (v, l, t, r, b, ol, ot, or, ob) -> place();
    private boolean dragging = false;

    public ToyPill(Activity activity) {
        this.activity = activity;
        store = ToyHub.get(activity).store();
        pill = new ToyPillView(activity, this);
        pill.setVisibility(View.GONE);
        root = activity.findViewById(android.R.id.content);
        root.addView(pill, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.LEFT));
        root.addOnLayoutChangeListener(settle);
        pill.addOnLayoutChangeListener(settle);
    }

    public void attach() {
        ToyHub.get(activity).watch(this);
        onToysChanged();
    }

    public void detach() {
        ToyHub.get(activity).unwatch(this);
        root.removeOnLayoutChangeListener(settle);
        pill.removeOnLayoutChangeListener(settle);
    }

    @Override
    public void onToysChanged() {
        ToyGuard guard = ToyHub.get(activity).guard();
        boolean show = guard.active() && !guard.onlyGreeting();
        pill.wear(ToyLook.kept(store));
        pill.show(guard, ToyWords.pill(guard));
        if (show && pill.getVisibility() != View.VISIBLE) {
            pill.setVisibility(View.VISIBLE);
            pill.bringToFront();
        } else if (!show && pill.getVisibility() == View.VISIBLE) {
            pill.setVisibility(View.GONE);
        }
    }

    @Override public void pressedStop() { ToyHub.get(activity).pressedStop(); }

    @Override
    public void movedBy(int dx, int dy) {
        dragging = true;
        pill.setX(PillPlace.inside(Math.round(pill.getX()) + dx, pill.getWidth(), root.getWidth(), margin()));
        pill.setY(PillPlace.inside(Math.round(pill.getY()) + dy, pill.getHeight(), root.getHeight(), margin()));
    }

    @Override
    public void letGo() {
        dragging = false;
        store.edit()
            .putFloat("pillX", PillPlace.share(Math.round(pill.getX()), root.getWidth(), pill.getWidth(), margin()))
            .putFloat("pillY", PillPlace.share(Math.round(pill.getY()), wholeHeight(), pill.getHeight(), margin()))
            .apply();
    }

    /** After every layout: a turn of the phone, a keyboard, longer words. */
    private void place() {
        if (dragging || pill.getWidth() == 0 || root.getWidth() == 0) return;
        pill.setX(PillPlace.at(store.getFloat("pillX", FIRST_X), root.getWidth(), pill.getWidth(), root.getWidth(), margin()));
        pill.setY(PillPlace.at(store.getFloat("pillY", FIRST_Y), wholeHeight(), pill.getHeight(), root.getHeight(), margin()));
    }

    /** The height without a keyboard, so the pill goes back to its place when the keyboard does. */
    private int wholeHeight() {
        return Math.max(root.getHeight(), activity.getResources().getDisplayMetrics().heightPixels);
    }

    private int margin() { return Math.round(8 * activity.getResources().getDisplayMetrics().density); }
}
