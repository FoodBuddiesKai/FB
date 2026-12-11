package com.foodbudies.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.foodbudies.app.ui.FoodBudiesTheme
import com.foodbudies.app.ui.RootScreen

class MainActivity : ComponentActivity() {
    private val state: AppState by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        lifecycle.addObserver(LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> state.startPolling()
                Lifecycle.Event.ON_STOP -> state.stopPolling()
                else -> Unit
            }
        })
        setContent { FoodBudiesTheme { RootScreen(state) } }
    }
}
