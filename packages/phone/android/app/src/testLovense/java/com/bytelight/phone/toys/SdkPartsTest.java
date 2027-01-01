// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import static org.junit.Assert.fail;

import org.junit.Test;

/** Lovense's file brings none of the libraries it uses. One left out would only show as a crash on the phone. */
public class SdkPartsTest {
    @Test
    public void everythingTheSdkCallsIsInTheApp() {
        String[] parts = {
            "com.lovense.sdklibrary.Lovense",
            "androidx.core.content.FileProvider",
            "androidx.lifecycle.Lifecycle",
            "androidx.room.RoomDatabase",
            "androidx.sqlite.db.SupportSQLiteDatabase",
            "com.google.gson.Gson",
            "com.hjq.permissions.XXPermissions",
            "com.tencent.mmkv.MMKV",
            "io.reactivex.Flowable",
            "io.reactivex.android.schedulers.AndroidSchedulers",
            "kotlinx.coroutines.BuildersKt",
            "me.jessyan.retrofiturlmanager.RetrofitUrlManager",
            "okhttp3.OkHttpClient",
            "org.greenrobot.eventbus.EventBus",
            "org.reactivestreams.Publisher",
            "retrofit2.Retrofit",
            "retrofit2.adapter.rxjava2.RxJava2CallAdapterFactory",
            "retrofit2.converter.gson.GsonConverterFactory",
        };
        StringBuilder missing = new StringBuilder();
        for (String part : parts) {
            try {
                Class.forName(part, false, getClass().getClassLoader());
            } catch (ClassNotFoundException | LinkageError gone) {
                missing.append(' ').append(part);
            }
        }
        if (missing.length() > 0) fail("Not in the app:" + missing);
    }
}
