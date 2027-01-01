// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.Arrays;
import java.util.List;

/** Every model in the README of Lovense's Android SDK 1.7.0, by the commands its table gives it. */
public class ToyModelTest {
    private int models = 0;

    private void check(String names, String commands, ToyPart... parts) {
        List<String> can = Arrays.asList(commands.split(" "));
        assertEquals(names, Arrays.asList(parts), ToyModel.parts(can));
        for (ToyPart part : parts) assertTrue(names + " takes " + ToyModel.command(part, can), can.contains(ToyModel.command(part, can)));
        models += names.split(", ").length;
    }

    @Test
    public void allOfThemCanBeMovedByWhatTheySurelyHave() {
        check("Ambi, Calor, Diamo, Domi, Domi2, Exomoon, Ferri, Gush, Hush, Hush2, Hyphy, Lush, Lush2, Lush3, Lush4, Mission, Mission2, Osci, Osci2, Vulse, Fizz, LushAnal, Glint", "VIBRATE", ToyPart.VIBRATE);
        check("Dolce, Edge, Edge2, Gemini", "VIBRATE VIBRATE1 VIBRATE2", ToyPart.VIBRATE, ToyPart.VIBRATE2);
        check("Flexer", "VIBRATE VIBRATE1 VIBRATE2 FLEXER_FINGER", ToyPart.VIBRATE, ToyPart.VIBRATE2, ToyPart.FINGER);
        check("Gravity", "VIBRATE VIBRATE1 VIBRATE2 THRUST", ToyPart.VIBRATE, ToyPart.VIBRATE2, ToyPart.THRUST);
        check("Gush2", "VIBRATE OSCILLATE", ToyPart.VIBRATE, ToyPart.OSCILLATE);
        check("Lapis", "VIBRATE VIBRATE1 VIBRATE2 VIBRATE3", ToyPart.VIBRATE, ToyPart.VIBRATE2, ToyPart.VIBRATE3);
        check("Max, Max2", "VIBRATE AIR_IN AIR_OUT AIR_AUTO", ToyPart.VIBRATE, ToyPart.PUMP, ToyPart.VENT);
        check("MiniXMachine, Solace, SolacePro, XMachine, Spinel", "VIBRATE THRUST", ToyPart.THRUST);
        check("Nora, Ridge, Velvo", "VIBRATE ROTATE", ToyPart.VIBRATE, ToyPart.ROTATE);
        check("Osci3", "VIBRATE VIBRATE1 VIBRATE2 OSCILLATE", ToyPart.VIBRATE, ToyPart.VIBRATE2, ToyPart.OSCILLATE);
        check("Tenera, Tenera2", "VIBRATE VIBRATE1", ToyPart.VIBRATE);
        check("Valor", "VIBRATE VIBRATE1 VIBRATE2 FINGERING", ToyPart.VIBRATE, ToyPart.VIBRATE2, ToyPart.FINGER);
        check("Nora2", "VIBRATE VIBRATE1 VIBRATE2 ROTATE", ToyPart.VIBRATE, ToyPart.VIBRATE2, ToyPart.ROTATE);
        assertEquals(46, models);
    }

    @Test
    public void somethingWithNothingToMoveIsNoToy() {
        assertTrue(ToyModel.parts(Arrays.asList("GET_BATTERY", "FLASH", "PRESET")).isEmpty());
    }

    @Test
    public void onlyLettingAirOutTakesTime() {
        for (ToyPart part : ToyPart.values()) assertEquals(part == ToyPart.VENT ? 3 : 0, ToyModel.off(part));
    }
}
