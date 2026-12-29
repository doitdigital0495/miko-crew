package com.getinfinitary.app

import android.app.Application
import android.content.ComponentName
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.Drawable
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.vector.PathParser
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.math.abs

/**
 * INF-13687: the app named no icon, so the home screen, the app list, recent apps and Android's settings drew Android's
 * default one. The icon is read as a launcher reads it, from the installed app's own window.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35])
class AppIconTest {
    // Robolectric answers getApplicationIcon from a table of its own; getActivityIcon reads the manifest, as on a phone.
    private val icon: Drawable
        get() {
            val context = ApplicationProvider.getApplicationContext<Application>()
            return context.packageManager.getActivityIcon(ComponentName(context, MainActivity::class.java))
        }

    @Test fun theLauncherDrawsMikoCrewsIcon() {
        val adaptive = icon as AdaptiveIconDrawable
        val drawn = unmasked(adaptive.background, adaptive.foreground)
        // Miko Crew's own logo (docs/fork-brand.md, "The logo"); the iPhone keeps another.
        val expected = drawnFlat(File(requireNotNull(System.getProperty("infinitary.appIcon"))))
        var difference = 0L
        for (y in 0 until SIZE) for (x in 0 until SIZE) {
            val a = drawn.getPixel(x, y)
            val b = expected.getPixel(x, y)
            difference += abs(Color.red(a) - Color.red(b)) + abs(Color.green(a) - Color.green(b)) + abs(Color.blue(a) - Color.blue(b))
        }
        val mean = difference / (SIZE * SIZE * 3.0)
        println("the launcher icon differs from the app icon by $mean a channel")
        assertTrue("The launcher icon differs from the app icon by $mean a channel", mean < 2)
    }

    @Test fun aThemedIconIsTheMarkAlone() {
        val mark = (icon as AdaptiveIconDrawable).monochrome
        assertNotNull("No layer for themed icons", mark)
        // A launcher tints the layer by its alpha, so anything of the tile in it would fill the whole icon with the tint.
        mark!!.setColorFilter(Color.GREEN, PorterDuff.Mode.SRC_IN)
        val drawn = unmasked(mark)
        assertEquals("the speech bubble", Color.GREEN, drawn.getPixel(750, 250))
        assertEquals("the bubble's tail", Color.GREEN, drawn.getPixel(360, 750))
        assertEquals("the prompt's arrow, cut out", Color.TRANSPARENT, drawn.getPixel(456, 440))
        assertEquals("the cursor, cut out", Color.TRANSPARENT, drawn.getPixel(625, 569))
        assertEquals("the tile's corner", Color.TRANSPARENT, drawn.getPixel(20, 20))
    }

    /** The layers' middle 72 of 108 dp, which is what every mask cuts from, at the app icon's own 1024 pixels. */
    private fun unmasked(vararg layers: Drawable): Bitmap {
        val bitmap = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val margin = SIZE / 4
        for (layer in layers) {
            layer.setBounds(-margin, -margin, SIZE + margin, SIZE + margin)
            layer.draw(canvas)
        }
        return bitmap
    }

    /** The asset's tile and paths, drawn flat at the launcher's size; it holds nothing else. */
    private fun drawnFlat(svg: File): Bitmap {
        val nodes = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(svg).documentElement.childNodes
        val bitmap = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        for (index in 0 until nodes.length) {
            val element = nodes.item(index) as? Element ?: continue
            val paint = Paint(Paint.ANTI_ALIAS_FLAG)
            val fill = element.getAttribute("fill")
            if (fill == "none") {
                paint.style = Paint.Style.STROKE
                paint.color = Color.parseColor(element.getAttribute("stroke"))
                paint.strokeWidth = element.getAttribute("stroke-width").toFloat()
                paint.strokeCap = Paint.Cap.ROUND
                paint.strokeJoin = Paint.Join.ROUND
            } else {
                paint.color = Color.parseColor(fill)
            }
            when (element.tagName) {
                "rect" -> canvas.drawRect(0f, 0f, SIZE.toFloat(), SIZE.toFloat(), paint)
                "path" -> canvas.drawPath(PathParser().parsePathString(element.getAttribute("d")).toPath().asAndroidPath(), paint)
                else -> error("The icon asset holds a <${element.tagName}> this test does not draw")
            }
        }
        return bitmap
    }

    private companion object {
        const val SIZE = 1024
    }
}
