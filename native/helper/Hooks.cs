using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace ZhiyiHelper
{
    /// <summary>全局低级鼠标/键盘钩子。回调里只做最少工作，事件入队后由写线程发送。</summary>
    static class Hooks
    {
        delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        static extern IntPtr SetWindowsHookEx(int idHook, HookProc lpfn, IntPtr hMod, uint dwThreadId);
        [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hhk);
        [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
        [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string lpModuleName);
        [DllImport("user32.dll")] static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);
        [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG lpMsg);
        [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG lpMsg);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);

        [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
        [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public POINT pt; public uint mouseData; public uint flags; public uint time; public IntPtr dwExtraInfo; }
        [StructLayout(LayoutKind.Sequential)] struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo; }
        [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public POINT pt; }

        const int WH_KEYBOARD_LL = 13;
        const int WH_MOUSE_LL = 14;
        const int WM_MOUSEMOVE = 0x0200;
        const int WM_LBUTTONDOWN = 0x0201;
        const int WM_RBUTTONDOWN = 0x0204;
        const int WM_MBUTTONDOWN = 0x0207;
        const int WM_MOUSEWHEEL = 0x020A;
        const int WM_MOUSEHWHEEL = 0x020E;
        const int WM_KEYDOWN = 0x0100;
        const int WM_SYSKEYDOWN = 0x0104;
        const int WM_KEYUP = 0x0101;
        const int WM_SYSKEYUP = 0x0105;

        static HookProc mouseProc;
        static HookProc keyProc;
        static IntPtr mouseHook = IntPtr.Zero;
        static IntPtr keyHook = IntPtr.Zero;
        static int lastMoveTick;
        static HashSet<int> downKeys = new HashSet<int>();

        public static bool MouseInstalled { get { return mouseHook != IntPtr.Zero; } }
        public static bool KeyboardInstalled { get { return keyHook != IntPtr.Zero; } }

        public static bool Install()
        {
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
            IntPtr hMod = GetModuleHandle(null);
            mouseProc = MouseCallback;
            keyProc = KeyboardCallback;
            mouseHook = SetWindowsHookEx(WH_MOUSE_LL, mouseProc, hMod, 0);
            keyHook = SetWindowsHookEx(WH_KEYBOARD_LL, keyProc, hMod, 0);
            return mouseHook != IntPtr.Zero && keyHook != IntPtr.Zero;
        }

        public static void Uninstall()
        {
            if (mouseHook != IntPtr.Zero) { UnhookWindowsHookEx(mouseHook); mouseHook = IntPtr.Zero; }
            if (keyHook != IntPtr.Zero) { UnhookWindowsHookEx(keyHook); keyHook = IntPtr.Zero; }
        }

        public static void Pump()
        {
            MSG msg;
            while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
            {
                TranslateMessage(ref msg);
                DispatchMessage(ref msg);
            }
        }

        static string KeyName(int vk)
        {
            switch (vk)
            {
                case 0x1B: return "Escape";
                case 0x11: case 0xA2: case 0xA3: return "Control";
                case 0x10: case 0xA0: case 0xA1: return "Shift";
                case 0x12: case 0xA4: case 0xA5: return "Alt";
                case 0x5B: case 0x5C: return "Meta";
                default: return "other";
            }
        }

        static IntPtr MouseCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                try
                {
                    MSLLHOOKSTRUCT info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                    if ((info.flags & 0x01) == 0) // 忽略注入事件
                    {
                        int msg = (int)wParam;
                        if (msg == WM_MOUSEMOVE)
                        {
                            int now = Environment.TickCount;
                            int diff = unchecked(now - lastMoveTick);
                            if (diff < 0 || diff >= 15)
                            {
                                lastMoveTick = now;
                                long t = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
                                Program.Send("{\"event\":\"mousemove\",\"x\":" + info.pt.X + ",\"y\":" + info.pt.Y + ",\"t\":" + t + "}");
                            }
                        }
                        else if (msg == WM_LBUTTONDOWN) Program.Send("{\"event\":\"mousedown\",\"button\":\"left\"}");
                        else if (msg == WM_RBUTTONDOWN) Program.Send("{\"event\":\"mousedown\",\"button\":\"right\"}");
                        else if (msg == WM_MBUTTONDOWN) Program.Send("{\"event\":\"mousedown\",\"button\":\"middle\"}");
                        else if (msg == WM_MOUSEWHEEL || msg == WM_MOUSEHWHEEL) Program.Send("{\"event\":\"mousewheel\"}");
                    }
                }
                catch { }
            }
            return CallNextHookEx(mouseHook, nCode, wParam, lParam);
        }

        static IntPtr KeyboardCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                try
                {
                    KBDLLHOOKSTRUCT info = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
                    if ((info.flags & 0x10) == 0) // 忽略注入事件
                    {
                        int msg = (int)wParam;
                        int vk = (int)info.vkCode;
                        if (msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN)
                        {
                            if (downKeys.Add(vk))
                            {
                                string name = KeyName(vk);
                                Program.Send("{\"event\":\"keydown\",\"key\":\"" + name + "\",\"vk\":" + vk + "}");
                            }
                        }
                        else if (msg == WM_KEYUP || msg == WM_SYSKEYUP)
                        {
                            downKeys.Remove(vk);
                            string name = KeyName(vk);
                            if (name != "other") Program.Send("{\"event\":\"keyup\",\"key\":\"" + name + "\"}");
                        }
                    }
                }
                catch { }
            }
            return CallNextHookEx(keyHook, nCode, wParam, lParam);
        }
    }
}
