using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

namespace ZhiyiHelper
{
    /// <summary>GDI 区域截图（物理像素）。</summary>
    static class ScreenCapture
    {
        [DllImport("user32.dll")] static extern int GetSystemMetrics(int nIndex);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);

        public static IntPtr BeginDpiAware()
        {
            try { return SetThreadDpiAwarenessContext(new IntPtr(-4)); } // PER_MONITOR_AWARE_V2
            catch { return IntPtr.Zero; }
        }

        public static string CaptureToFile(int x, int y, int w, int h, string path, out int outW, out int outH, out string error)
        {
            outW = 0; outH = 0; error = null;
            IntPtr old = BeginDpiAware();
            try
            {
                if (w <= 0 || h <= 0 || w > 8000 || h > 8000) { error = "bad_size"; return null; }
                // GDI+ 的 Save 要求 Windows 反斜杠路径
                path = path.Replace('/', '\\');
                int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
                int x1 = Math.Max(x, vx), y1 = Math.Max(y, vy);
                int x2 = Math.Min(x + w, vx + vw), y2 = Math.Min(y + h, vy + vh);
                if (x2 <= x1 || y2 <= y1) { error = "out_of_screen"; return null; }
                int cw = x2 - x1, ch = y2 - y1;
                using (Bitmap bmp = new Bitmap(cw, ch, PixelFormat.Format32bppRgb))
                {
                    using (Graphics g = Graphics.FromImage(bmp))
                    {
                        g.CopyFromScreen(x1, y1, 0, 0, new Size(cw, ch), CopyPixelOperation.SourceCopy);
                    }
                    string dir = Path.GetDirectoryName(path);
                    if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
                    bmp.Save(path, ImageFormat.Png);
                }
                outW = cw; outH = ch;
                return path;
            }
            catch (Exception ex)
            {
                error = ex.GetType().Name + ": " + ex.Message + " @" + (ex.TargetSite != null ? ex.TargetSite.Name : "?");
                return null;
            }
            finally
            {
                if (old != IntPtr.Zero) { try { SetThreadDpiAwarenessContext(old); } catch { } }
            }
        }
    }
}
