package com.foodbudies.app

import android.app.Application

class FoodBudiesApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Api.init(this)
    }
}
