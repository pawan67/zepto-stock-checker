package com.zeptofinder.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Register the on-device Zepto HTTP bridge before the bridge boots.
        registerPlugin(ZeptoHttpPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
