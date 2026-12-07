package com.winetime.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.widget.RemoteViews

class WineWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        WidgetUpdater.update(context, WineState.compute(context))
        WatchService.start(context)
    }

    override fun onEnabled(context: Context) {
        WatchService.start(context)
    }
}

object WidgetUpdater {
    fun update(ctx: Context, s: WineState) {
        val mgr = AppWidgetManager.getInstance(ctx)
        val ids = mgr.getAppWidgetIds(ComponentName(ctx, WineWidget::class.java))
        if (ids.isEmpty()) return

        val views = RemoteViews(ctx.packageName, R.layout.widget_wine)
        views.setImageViewBitmap(R.id.glass, GlassRenderer.render(240, 320, s.fraction))
        views.setTextViewText(R.id.remaining, TimeText.headline(s))
        views.setTextViewText(R.id.sub, TimeText.subline(s))
        val warn = s.hasPermission && s.remainingMinutes <= 10
        views.setTextColor(R.id.remaining, if (warn) Color.rgb(0xFF, 0x8A, 0x8A) else Color.WHITE)

        val open = PendingIntent.getActivity(
            ctx, 0,
            Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        views.setOnClickPendingIntent(R.id.root, open)
        mgr.updateAppWidget(ids, views)
    }
}
