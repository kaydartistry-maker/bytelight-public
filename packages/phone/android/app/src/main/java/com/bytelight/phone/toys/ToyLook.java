// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.content.SharedPreferences;
import android.graphics.Color;

/**
 * The house's colors for the pill. The page hands them over; they are kept, so
 * the pill wears them before the page is up and when it never comes. STOP's own
 * red is not among them.
 */
final class ToyLook {
    static final int STOP_RED = 0xFFC62836;
    static final int STOP_INK = 0xFFFFFFFF;

    final int surface;
    final int ink;
    final int accent;

    private ToyLook(int surface, int ink, int accent) {
        // Never see-through: it has to read over anything.
        this.surface = surface | 0xFF000000;
        this.ink = readable(ink | 0xFF000000, this.surface);
        this.accent = accent | 0xFF000000;
    }

    static ToyLook kept(SharedPreferences store) {
        return new ToyLook(
            store.getInt("lookSurface", 0xFF101722),
            store.getInt("lookInk", 0xFFE8EEF6),
            store.getInt("lookAccent", 0xFF8FB3D9));
    }

    /** Anything that isn't #rrggbb leaves things as they were. */
    static void keep(SharedPreferences store, String surface, String ink, String accent) {
        Integer s = read(surface), i = read(ink), a = read(accent);
        if (s == null || i == null || a == null) return;
        store.edit().putInt("lookSurface", s).putInt("lookInk", i).putInt("lookAccent", a).apply();
    }

    private static Integer read(String color) {
        return color != null && color.matches("#[0-9a-fA-F]{6}") ? Color.parseColor(color) : null;
    }

    private static int readable(int ink, int on) {
        return Math.abs(light(ink) - light(on)) >= 100 ? ink : light(on) > 140 ? 0xFF101722 : 0xFFFFFFFF;
    }

    private static double light(int c) {
        return 0.299 * Color.red(c) + 0.587 * Color.green(c) + 0.114 * Color.blue(c);
    }
}
