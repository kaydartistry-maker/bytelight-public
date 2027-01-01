// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;

/**
 * What a toy can do, read from the commands its maker's SDK says it takes, and
 * which command moves which part. It goes by the commands and never by a name,
 * so a model that comes out later works too, as far as it does something known
 * here. Written from the table in the README of Lovense's Android SDK 1.7.0.
 */
final class ToyModel {
    private ToyModel() {}

    /** Everything that can move, the main thing first. Empty when there is nothing this app can move. */
    static List<ToyPart> parts(Collection<String> can) {
        List<ToyPart> parts = new ArrayList<>();
        boolean two = twoVibrators(can);
        // The README lists "vibrate" for every model, also for a machine that only thrusts. Only
        // what a toy surely has is ever moved, so on those it is thrusting and nothing else.
        if (can.contains("THRUST") && !two) return Collections.singletonList(ToyPart.THRUST);
        if (can.contains("VIBRATE")) parts.add(ToyPart.VIBRATE);
        if (two) parts.add(ToyPart.VIBRATE2);
        if (two && can.contains("VIBRATE3")) parts.add(ToyPart.VIBRATE3);
        if (can.contains("THRUST")) parts.add(ToyPart.THRUST);
        if (can.contains("ROTATE")) parts.add(ToyPart.ROTATE);
        if (can.contains("OSCILLATE")) parts.add(ToyPart.OSCILLATE);
        if (can.contains("FINGERING") || can.contains("FLEXER_FINGER")) parts.add(ToyPart.FINGER);
        if (can.contains("AIR_AUTO") && can.contains("AIR_OUT")) {
            parts.add(ToyPart.PUMP);
            parts.add(ToyPart.VENT);
        }
        return parts;
    }

    /** On the Nora 2 "vibrate" moves only the first motor, so with two they are told one by one, everywhere. */
    private static boolean twoVibrators(Collection<String> can) { return can.contains("VIBRATE1") && can.contains("VIBRATE2"); }

    /** The SDK's name for the command that moves this part. */
    static String command(ToyPart part, Collection<String> can) {
        switch (part) {
            case VIBRATE: return twoVibrators(can) ? "VIBRATE1" : "VIBRATE";
            case FINGER: return can.contains("FINGERING") ? "FINGERING" : "FLEXER_FINGER";
            case PUMP: return "AIR_AUTO";
            case VENT: return "AIR_OUT";
            default: return part.name();
        }
    }

    /** What goes with that command to stop. Letting air out takes seconds, three at most. */
    static int off(ToyPart part) { return part == ToyPart.VENT ? 3 : 0; }
}
