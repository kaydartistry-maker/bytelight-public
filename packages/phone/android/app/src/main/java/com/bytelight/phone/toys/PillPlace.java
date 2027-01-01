// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

/**
 * Where the pill sits. It is kept as a share of the free room, so it lands in
 * the same corner after a turn of the phone, and is always wholly on screen.
 */
final class PillPlace {
    private PillPlace() {}

    /** From a kept share to a place. A keyboard may leave less room than the share was meant for. */
    static int at(float share, int whole, int pill, int roomNow, int margin) {
        int free = Math.max(0, whole - pill - 2 * margin);
        int wanted = margin + Math.round(safe(share) * free);
        return inside(wanted, pill, roomNow, margin);
    }

    static int inside(int wanted, int pill, int room, int margin) {
        return Math.max(margin, Math.min(wanted, Math.max(margin, room - pill - margin)));
    }

    static float share(int at, int whole, int pill, int margin) {
        int free = whole - pill - 2 * margin;
        return free <= 0 ? 0 : safe((at - margin) / (float) free);
    }

    private static float safe(float share) {
        return share >= 0 ? Math.min(1, share) : 0; // NaN too
    }
}
