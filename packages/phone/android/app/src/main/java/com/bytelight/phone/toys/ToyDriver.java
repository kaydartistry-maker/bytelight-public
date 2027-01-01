// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import java.util.List;

/**
 * What a toy maker's SDK has to be able to do for us. The one that talks to a
 * real toy lives in app/src/lovense and is only compiled when the SDK file is
 * there, so the app builds and runs without it.
 *
 * It may hold several toys at once. Nothing it does for one may touch another.
 */
public interface ToyDriver {
    enum Link { CONNECTING, READY, LOST, FAILED }

    interface Listener {
        /** The name is only for reading. It may be null. */
        void onFound(String toyId, String name);
        void onSearchDone(String problem);
        /** The problem goes with FAILED: "connect", or "not-supported" for a toy with nothing in it that this app can move. */
        void onLink(String toyId, Link link, String problem);
        void onBattery(String toyId, int percent, boolean rough);
        /** One step or stop landed on some part. Never called for battery or settings: ToyGuard counts these. */
        void onAnswered(String toyId);
        /** The toy's own settings, as it read them back. */
        void onSafety(String toyId, boolean stopsWhenLinkDrops, boolean resumesLastLevel);
    }

    /** The token goes to the SDK and nowhere else. Never log it. */
    void start(String token, Listener listener);

    void search();
    void stopSearch();
    /** One at a time. A search that is still going has to be over first. */
    void connect(String toyId);
    void disconnect(String toyId);

    /** Everything on it that can move, from READY on. */
    List<ToyPart> parts(String toyId);

    /** Each answers how many commands it wrote to the toy. */
    int set(String toyId, ToyPart part, int step);
    int off(String toyId, ToyPart part);

    void askBattery(String toyId);
    /** Ask the toy to stop by itself when the link drops and not to resume, then read both back. */
    void setSafety(String toyId);
}
