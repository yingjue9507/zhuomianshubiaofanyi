using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Automation.Text;
using IDataObject = System.Windows.Forms.IDataObject;
using SWPoint = System.Windows.Point;
using WRect = System.Windows.Rect;

namespace ZhiyiHelper
{
    /// <summary>UI Automation 取词与选区读取。</summary>
    static class UiaReader
    {
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr ctx);
        [DllImport("user32.dll")] static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
        [DllImport("user32.dll")] static extern uint MapVirtualKey(uint uCode, uint uMapType);

        [StructLayout(LayoutKind.Sequential)]
        struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
        [StructLayout(LayoutKind.Explicit, Size = 40)]
        struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KEYBDINPUT ki; }

        static void DpiAware()
        {
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch { }
        }

        public class ReadResult
        {
            public string Text;
            public string Source;
            public int[] Bounds;
        }

        static ReadResult Make(string text, string source, int[] bounds)
        {
            ReadResult r = new ReadResult();
            r.Text = text; r.Source = source; r.Bounds = bounds;
            return r;
        }

        /// <summary>
        /// 读取指针处的文字：优先用 TextPattern.RangeFromPoint 按几何位置精确定位单词/行，
        /// 其次用元素矩形与文字宽度估算指针所在单词，尽量不返回与指针无关的整段文字。
        /// </summary>
        public static ReadResult ReadText(int x, int y)
        {
            DpiAware();
            ReadResult r = ReadTextOnce(x, y);
            if (r != null && !string.IsNullOrEmpty(r.Text)) return r;
            // 浏览器/Electron 首次访问 UIA 时无障碍树可能还没建好：稍等后重试一次
            Thread.Sleep(70);
            return ReadTextOnce(x, y);
        }

        static ReadResult ReadTextOnce(int x, int y)
        {
            try
            {
                AutomationElement el = AutomationElement.FromPoint(new SWPoint(x, y));
                if (el == null) return null;
                AutomationElement cur = el;
                string genericName = null;
                int[] genericBounds = null;
                string loopName = null;
                int[] loopBounds = null;
                for (int depth = 0; depth < 6 && cur != null; depth++)
                {
                    ControlType ct = null;
                    string name = "";
                    WRect br = WRect.Empty;
                    try
                    {
                        ct = cur.Current.ControlType;
                        name = (cur.Current.Name ?? "").Trim();
                        br = cur.Current.BoundingRectangle;
                    }
                    catch { }

                    if (ct == ControlType.Text || ct == ControlType.Hyperlink)
                    {
                        if (name.Length > 0 && name.Length <= 1500)
                        {
                            // 1) TextPattern 在指针处精确定位
                            string precise = ReadByTextPattern(cur, x, y, false);
                            if (!string.IsNullOrEmpty(precise)) return Make(precise, "uia-text", SafeBounds(cur));
                            // 2) 用元素矩形与字符宽度估算指针处的单词/行
                            string picked = PickFromNamedText(name, x, y, br);
                            if (!string.IsNullOrEmpty(picked)) return Make(picked, "uia-name", SafeBounds(cur));
                            // 3) 定位不可靠时记下短名字作兜底，长段落交给上层（Document 的 TextPattern）
                            if (loopName == null && name.Length <= 100) { loopName = name; loopBounds = SafeBounds(cur); }
                        }
                    }
                    else if (ct == ControlType.Edit || ct == ControlType.Document)
                    {
                        string t = ReadByTextPattern(cur, x, y, true);
                        if (!string.IsNullOrEmpty(t)) return Make(t, "uia-text", SafeBounds(cur));
                        string v = ReadValue(cur);
                        if (!string.IsNullOrEmpty(v) && (br.IsEmpty || br.Height <= 48))
                        {
                            // 只在单行控件（或未知矩形）时用 Value，避免把整篇文档当成指针处文字
                            string vt = PickFromNamedText(v, x, y, br);
                            if (!string.IsNullOrEmpty(vt)) return Make(vt, "uia-value", SafeBounds(cur));
                        }
                    }
                    // 列表/菜单/树/选项卡/工具提示等带名称的条目，作为兜底候选
                    if (genericName == null && name.Length > 0 && name.Length <= 120 &&
                        (ct == ControlType.ListItem || ct == ControlType.MenuItem || ct == ControlType.TreeItem ||
                         ct == ControlType.TabItem || ct == ControlType.DataItem || ct == ControlType.ToolTip))
                    {
                        genericName = name;
                        genericBounds = SafeBounds(cur);
                    }
                    try { cur = TreeWalker.ControlViewWalker.GetParent(cur); } catch { break; }
                }
                if (genericName != null) return Make(genericName, "uia-item", genericBounds);
                if (loopName != null) return Make(loopName, "uia-name", loopBounds);
            }
            catch { return null; }
            return null;
        }

        static string ReadValue(AutomationElement el)
        {
            try
            {
                object p;
                if (el.TryGetCurrentPattern(ValuePattern.Pattern, out p))
                {
                    return ((ValuePattern)p).Current.Value;
                }
            }
            catch { }
            return null;
        }

        /// <summary>
        /// 用 TextPattern.RangeFromPoint 取指针处的单词；allowLine 为 true 且指针不在单词上时取所在行。
        /// 指针离文字较远时返回 null。
        /// </summary>
        static string ReadByTextPattern(AutomationElement el, int x, int y, bool allowLine)
        {
            try
            {
                object patObj;
                if (!el.TryGetCurrentPattern(TextPattern.Pattern, out patObj)) return null;
                TextPattern tp = (TextPattern)patObj;
                TextPatternRange at;
                try { at = tp.RangeFromPoint(new SWPoint(x, y)); } catch { return null; }
                if (at == null) return null;

                // 1) 指针正下方的单词：返回从该单词向右到行尾的文字（多词/整句按长文本翻译）
                try
                {
                    TextPatternRange wr = at.Clone();
                    wr.ExpandToEnclosingUnit(TextUnit.Word);
                    string wt = wr.GetText(-1);
                    if (!string.IsNullOrEmpty(wt))
                    {
                        WRect[] wrs = wr.GetBoundingRectangles();
                        bool onWord = false;
                        if (wrs != null)
                        {
                            for (int i = 0; i < wrs.Length; i++)
                            {
                                WRect r = wrs[i];
                                if (r.Width <= 0 || r.Height <= 0) continue;
                                if (x >= r.Left - 2 && x <= r.Right + 2 && y >= r.Top - 3 && y <= r.Bottom + 3) { onWord = true; break; }
                            }
                        }
                        if (onWord)
                        {
                            string right = ReadRightToLineEnd(at, wr);
                            if (!string.IsNullOrEmpty(right)) return right;
                            string w = TrimWord(wt);
                            if (w.Length > 0 && w.Length <= 60) return w;
                        }
                    }
                }
                catch { }

                if (!allowLine) return null;

                // 2) 指针所在的一行（只在指针贴近该行矩形时采用）
                try
                {
                    TextPatternRange lr = at.Clone();
                    lr.ExpandToEnclosingUnit(TextUnit.Line);
                    WRect[] lrs = lr.GetBoundingRectangles();
                    if (lrs == null || lrs.Length == 0) return null;
                    bool nearLine = false;
                    for (int i = 0; i < lrs.Length; i++)
                    {
                        WRect r = lrs[i];
                        if (r.Width <= 0 || r.Height <= 0) continue;
                        if (y >= r.Top - 12 && y <= r.Bottom + 12 && x >= r.Left - 60 && x <= r.Right + 60) { nearLine = true; break; }
                    }
                    if (!nearLine) return null;
                    string lt = lr.GetText(-1);
                    if (lt == null) return null;
                    lt = lt.Replace("\r\n", " ").Replace('\r', ' ').Replace('\n', ' ').Trim();
                    if (lt.Length == 0) return null;
                    if (lt.Length > 400) lt = lt.Substring(0, 400);
                    return lt;
                }
                catch { }
                return null;
            }
            catch { return null; }
        }

        /// <summary>
        /// 从指针所在单词的起点向右读到所在行行尾（去掉换行与首尾空白，最多 400 字符）。
        /// </summary>
        static string ReadRightToLineEnd(TextPatternRange at, TextPatternRange wordRange)
        {
            try
            {
                TextPatternRange lr = at.Clone();
                lr.ExpandToEnclosingUnit(TextUnit.Line);
                lr.MoveEndpointByRange(TextPatternRangeEndpoint.Start, wordRange, TextPatternRangeEndpoint.Start);
                string t = lr.GetText(-1);
                if (t == null) return null;
                t = t.Replace("\r\n", " ").Replace('\r', ' ').Replace('\n', ' ').Trim();
                if (t.Length == 0) return null;
                if (t.Length > 400) t = t.Substring(0, 400);
                return t;
            }
            catch { return null; }
        }

        /// <summary>
        /// 根据元素矩形和文字内容估算指针位置：从指针所在单词向右到行尾。
        /// 返回 null 表示无法可靠定位（例如名字是自动换行的长段落）。
        /// </summary>
        static string PickFromNamedText(string name, int x, int y, WRect br)
        {
            if (string.IsNullOrEmpty(name)) return null;
            string clean = name.Replace("\r\n", "\n").Replace('\r', '\n').Trim();
            if (clean.Length == 0) return null;
            if (clean.Length > 400) clean = clean.Substring(0, 400);
            bool hasRect = !br.IsEmpty && br.Width > 0 && br.Height > 0;
            if (!hasRect) return clean;

            bool inside = x >= br.Left - 24 && x <= br.Right + 24 && y >= br.Top - 10 && y <= br.Bottom + 10;
            if (!inside) return clean;

            string[] lines = clean.Split('\n');
            string line;
            if (lines.Length == 1)
            {
                if (br.Height > 36 && clean.Length > 60)
                {
                    // 名字是一整段（可能自动换行），用矩形定位行不可靠：交给上层 TextPattern
                    return null;
                }
                line = lines[0].Trim();
            }
            else
            {
                double ratio = (y - br.Top) / Math.Max(1.0, br.Height);
                int li = (int)Math.Floor(ratio * lines.Length);
                if (li < 0) li = 0; if (li >= lines.Length) li = lines.Length - 1;
                line = lines[li].Trim();
            }
            if (line.Length == 0) line = clean;

            // 短标签整段返回（如 "OK"、"Sign in"）
            string[] words = line.Split(new char[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
            if (words.Length <= 3 && line.Length <= 32) return line;

            // 单行：按字符宽度估算指针所在单词
            if (line.Length > 1)
            {
                double total = 0;
                double[] w = new double[line.Length];
                for (int i = 0; i < line.Length; i++) { w[i] = CharWeight(line[i]); total += w[i]; }
                if (total > 0)
                {
                    double target = (x - br.Left) / br.Width * total;
                    if (target < 0) target = 0; if (target > total) target = total;
                    double acc = 0;
                    int idx = line.Length - 1;
                    for (int i = 0; i < line.Length; i++)
                    {
                        if (acc + w[i] > target) { idx = i; break; }
                        acc += w[i];
                    }
                    int a = idx, b = idx;
                    while (a > 0 && IsWordChar(line[a - 1])) a--;
                    while (b < line.Length - 1 && IsWordChar(line[b + 1])) b++;
                    if (IsWordChar(line[a]) && IsWordChar(line[b]))
                    {
                        // 从指针所在单词起向右取到行尾：多个单词/整句按长文本翻译
                        string right = line.Substring(a).Trim();
                        if (right.Length > 400) right = right.Substring(0, 400);
                        if (right.Length > 0) return right;
                    }
                }
            }
            return line;
        }

        static double CharWeight(char c)
        {
            if (c == ' ') return 0.3;
            if (c == 'i' || c == 'l' || c == 'I' || c == 'j' || c == 't' || c == 'f' || c == 'r' ||
                c == '.' || c == ',' || c == '\'' || c == ';' || c == ':' || c == '!' || c == '|') return 0.45;
            if (c == 'm' || c == 'w' || c == 'M' || c == 'W') return 1.5;
            if (c >= 'A' && c <= 'Z') return 1.15;
            if (c >= '0' && c <= '9') return 0.95;
            return 0.9;
        }

        static string TrimWord(string s)
        {
            if (s == null) return "";
            s = s.Trim();
            int a = 0, b = s.Length - 1;
            while (a <= b && !IsWordChar(s[a])) a++;
            while (b >= a && !IsWordChar(s[b])) b--;
            if (a > b) return "";
            return s.Substring(a, b - a + 1);
        }

        static bool IsWordChar(char c)
        {
            return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '\'' || c == '-' || c == '_';
        }

        static int[] SafeBounds(AutomationElement el)
        {
            try
            {
                System.Windows.Rect r = el.Current.BoundingRectangle;
                if (r.IsEmpty) return null;
                return new int[] { (int)r.Left, (int)r.Top, (int)r.Right, (int)r.Bottom };
            }
            catch { return null; }
        }

        /// <summary>通过 UIA 读取当前焦点控件的选中文字。</summary>
        public static string GetSelectionByUia()
        {
            DpiAware();
            try
            {
                AutomationElement f = AutomationElement.FocusedElement;
                AutomationElement cur = f;
                for (int d = 0; d < 6 && cur != null; d++)
                {
                    object p;
                    try
                    {
                        if (cur.TryGetCurrentPattern(TextPattern.Pattern, out p))
                        {
                            TextPatternRange[] sel = ((TextPattern)p).GetSelection();
                            if (sel != null && sel.Length > 0)
                            {
                                string t = sel[0].GetText(-1);
                                if (!string.IsNullOrEmpty(t) && t.Trim().Length > 0) return t.Trim();
                            }
                        }
                    }
                    catch { }
                    try { cur = TreeWalker.ControlViewWalker.GetParent(cur); } catch { break; }
                }
            }
            catch { }
            return null;
        }

        /// <summary>保存剪贴板 → 模拟 Ctrl+C → 读取文字 → 恢复剪贴板。</summary>
        public static string CopySelection()
        {
            string result = null;
            Thread th = new Thread(delegate()
            {
                try
                {
                    IDataObject backup = null;
                    string before = null;
                    try
                    {
                        if (System.Windows.Forms.Clipboard.ContainsText()) before = System.Windows.Forms.Clipboard.GetText();
                        backup = System.Windows.Forms.Clipboard.GetDataObject();
                    }
                    catch { }

                    SendCtrlC();
                    string got = null;
                    for (int i = 0; i < 12; i++)
                    {
                        Thread.Sleep(40);
                        try
                        {
                            if (System.Windows.Forms.Clipboard.ContainsText())
                            {
                                string cur = System.Windows.Forms.Clipboard.GetText();
                                if (cur != before && cur.Length > 0) { got = cur; break; }
                                if (cur == before && i >= 6) break; // 选区没变，不等待
                            }
                        }
                        catch { }
                    }
                    result = got;
                    // 恢复剪贴板：只在内容变化时写回
                    try
                    {
                        string nowText = System.Windows.Forms.Clipboard.ContainsText() ? System.Windows.Forms.Clipboard.GetText() : null;
                        bool changed = (got != null) || (nowText != before);
                        if (changed)
                        {
                            if (backup != null) System.Windows.Forms.Clipboard.SetDataObject(backup, true);
                            else System.Windows.Forms.Clipboard.Clear();
                        }
                    }
                    catch { }
                }
                catch { }
            });
            th.SetApartmentState(ApartmentState.STA);
            th.IsBackground = true;
            th.Start();
            if (!th.Join(1500)) return null;
            return result;
        }

        static void SendCtrlC()
        {
            INPUT[] inputs = new INPUT[4];
            ushort vkCtrl = 0x11, vkC = 0x43;
            inputs[0].type = 1; inputs[0].ki.wVk = vkCtrl; inputs[0].ki.wScan = (ushort)MapVirtualKey(vkCtrl, 0);
            inputs[1].type = 1; inputs[1].ki.wVk = vkC; inputs[1].ki.wScan = (ushort)MapVirtualKey(vkC, 0);
            inputs[2].type = 1; inputs[2].ki.wVk = vkC; inputs[2].ki.wScan = (ushort)MapVirtualKey(vkC, 0); inputs[2].ki.dwFlags = 2;
            inputs[3].type = 1; inputs[3].ki.wVk = vkCtrl; inputs[3].ki.wScan = (ushort)MapVirtualKey(vkCtrl, 0); inputs[3].ki.dwFlags = 2;
            SendInput(4, inputs, Marshal.SizeOf(typeof(INPUT)));
        }
    }
}
