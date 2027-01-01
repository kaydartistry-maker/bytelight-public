// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** What this build of the app has in it, for the page to ask before it uses it. */
@CapacitorPlugin(name = "BytelightShell")
public class ShellPlugin extends Plugin {
    @PluginMethod
    public void info(PluginCall call) {
        JSObject out = new JSObject();
        // Only there when the build was given google-services.json. Without it,
        // asking Firebase for anything closes the app.
        out.put("push", getContext().getResources()
            .getIdentifier("google_app_id", "string", getContext().getPackageName()) != 0);
        call.resolve(out);
    }
}
