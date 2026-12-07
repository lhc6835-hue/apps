package com.winetime.app

import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context

class AdminReceiver : DeviceAdminReceiver() {
    companion object {
        fun component(ctx: Context) = ComponentName(ctx, AdminReceiver::class.java)

        fun isActive(ctx: Context): Boolean =
            ctx.getSystemService(DevicePolicyManager::class.java)?.isAdminActive(component(ctx)) == true

        fun lockNow(ctx: Context): Boolean {
            if (!isActive(ctx)) return false
            return try {
                ctx.getSystemService(DevicePolicyManager::class.java)?.lockNow()
                true
            } catch (e: SecurityException) {
                false
            }
        }
    }
}
