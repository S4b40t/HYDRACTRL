// SPDX-License-Identifier: AGPL-3.0-only

#include <ableton/Link.hpp>

#include <array>
#include <charconv>
#include <chrono>
#include <cmath>
#include <cwchar>
#include <exception>
#include <iomanip>
#include <iostream>
#include <locale>
#include <numeric>
#include <optional>
#include <string>
#include <string_view>

#ifdef _WIN32
#include <windows.h>
#endif

namespace
{
using Microseconds = std::chrono::microseconds;
constexpr double kMinBpm = 40.0;
constexpr double kMaxBpm = 300.0;
constexpr int kQuantum = 4;

template <typename Char>
std::optional<double> parseBpm(std::basic_string_view<Char> text)
{
  const auto first = text.find_first_not_of(static_cast<Char>(' '));
  if (first == text.npos) return {};
  text = text.substr(first, text.find_last_not_of(static_cast<Char>(' ')) - first + 1);
  std::string decimal;
  for (const auto ch : text)
  {
    if ((ch < '0' || ch > '9') && ch != '.') return {};
    decimal += static_cast<char>(ch);
  }
  double bpm = 0;
  const auto end = decimal.data() + decimal.size();
  const auto result = std::from_chars(decimal.data(), end, bpm, std::chars_format::fixed);
  if (result.ec != std::errc{} || result.ptr != end || bpm < kMinBpm || bpm > kMaxBpm)
    return {};
  return bpm;
}

class TapTempo
{
public:
  bool add(Microseconds now)
  {
    if (lastTap)
    {
      if (now - *lastTap < fastest) return false;
      expire(now);
    }
    if (lastTap)
    {
      intervals[nextInterval] = now - *lastTap;
      nextInterval = (nextInterval + 1) % intervals.size();
      if (count < intervals.size()) ++count;
    }
    lastTap = now;
    return true;
  }

  void expire(Microseconds now)
  {
    if (lastTap && now - *lastTap > slowest) reset();
  }

  void reset()
  {
    lastTap.reset();
    count = nextInterval = 0;
  }

  std::optional<double> bpm() const
  {
    if (count < 2) return {};
    const auto sum = std::accumulate(intervals.begin(), intervals.begin() + count, Microseconds{0});
    return 60000000.0 * count / sum.count();
  }

  std::size_t taps() const { return lastTap ? count + 1 : 0; }

private:
  static constexpr Microseconds fastest{static_cast<long long>(60000000 / kMaxBpm)};
  static constexpr Microseconds slowest{static_cast<long long>(60000000 / kMinBpm)};
  std::array<Microseconds, 6> intervals{};
  std::optional<Microseconds> lastTap;
  std::size_t count = 0;
  std::size_t nextInterval = 0;
};

struct SessionSample
{
  double bpm;
  double phase;
  std::size_t peers;
  bool enabled;
};

class TestPeer
{
public:
  TestPeer()
  {
    link.enableStartStopSync(false);
    link.enable(true);
  }

  ~TestPeer() { link.enable(false); }

  bool selectTempo(double bpm)
  {
    if (!enabled() || !std::isfinite(bpm) || bpm < kMinBpm || bpm > kMaxBpm) return false;
    taps.reset();
    setTempo(bpm);
    return true;
  }

  bool tap(Microseconds timestamp)
  {
    if (!enabled() || !taps.add(timestamp)) return false;
    if (const auto bpm = taps.bpm()) setTempo(*bpm);
    return true;
  }

  bool alignBeat()
  {
    if (!enabled()) return false;
    const auto now = link.clock().micros();
    auto state = link.captureAppSessionState();
    const auto beat = state.beatAtTime(now, kQuantum);
    // Preserve the nearest cycle number while making this instant its downbeat.
    state.forceBeatAtTime(std::round(beat / kQuantum) * kQuantum, now, kQuantum);
    link.commitAppSessionState(state);
    return true;
  }

  void setEnabled(bool enabled)
  {
    if (!enabled) taps.reset();
    link.enable(enabled);
  }

  bool enabled() const { return link.isEnabled(); }
  SessionSample sample() const
  {
    const auto state = link.captureAppSessionState();
    const auto active = enabled();
    return {state.tempo(), state.phaseAtTime(link.clock().micros(), kQuantum),
      active ? link.numPeers() : 0, active};
  }

  TapTempo taps;

private:
  void setTempo(double bpm)
  {
    auto state = link.captureAppSessionState();
    // Link anchors the tempo change at the current host time, preserving the beat there.
    state.setTempo(bpm, link.clock().micros());
    link.commitAppSessionState(state);
  }

  ableton::Link link{120.0};
};

// Deterministic automation of the same controls the Windows GUI exposes.
int runPipeTest()
{
  TestPeer peer;
  std::cout.imbue(std::locale::classic());
  std::cout << std::setprecision(12);
  std::string command;
  while (std::getline(std::cin, command))
  {
    if (!command.empty() && command.back() == '\r') command.pop_back();
    if (command == "quit") break;
    bool extended = true;
    bool accepted = true;
    if (command.compare(0, 4, "bpm ") == 0)
    {
      const auto bpm = parseBpm(std::string_view(command).substr(4));
      accepted = bpm && peer.selectTempo(*bpm);
    }
    else if (command.compare(0, 4, "tap ") == 0)
    {
      Microseconds::rep timestamp = 0;
      const auto end = command.data() + command.size();
      const auto result = std::from_chars(command.data() + 4, end, timestamp);
      accepted = result.ec == std::errc{} && result.ptr == end && timestamp >= 0
        && peer.tap(Microseconds{timestamp});
    }
    else if (command == "align") accepted = peer.alignBeat();
    else if (command != "sample-sync")
    {
      extended = false;
      if (command == "connect") peer.setEnabled(true);
      else if (command == "disconnect") peer.setEnabled(false);
      else if (command == "90" || command == "120" || command == "140")
        peer.selectTempo(*parseBpm(std::string_view(command)));
      else if (command != "sample") return 2;
    }

    const auto sample = peer.sample();
    std::cout << "{\"bpm\":" << sample.bpm << ",\"peers\":" << sample.peers
              << ",\"enabled\":" << (sample.enabled ? "true" : "false");
    if (extended)
    {
      std::cout << ",\"accepted\":" << (accepted ? "true" : "false")
                << ",\"phase\":" << sample.phase << ",\"taps\":" << peer.taps.taps()
                << ",\"tapBpm\":";
      if (const auto estimate = peer.taps.bpm()) std::cout << *estimate;
      else std::cout << "null";
    }
    std::cout << "}\n" << std::flush;
    if (!std::cout) break;
  }
  return 0;
}

#ifdef _WIN32
constexpr int kStatus = 101;
constexpr int kToggle = 102;
constexpr int kBpm90 = 103;
constexpr int kBpm120 = 104;
constexpr int kBpm140 = 105;
constexpr int kBpmInput = 106;
constexpr int kSetBpm = 107;
constexpr int kTap = 108;
constexpr int kAlign = 109;
constexpr int kTapStatus = 110;
constexpr int kFeedback = 111;
constexpr int kFirstBeat = 112;
constexpr int kMessage = kFirstBeat + kQuantum;

int dpi = 96;

int scaled(int pixels) { return MulDiv(pixels, dpi, 96); }

Microseconds tapClock()
{
  return std::chrono::duration_cast<Microseconds>(std::chrono::steady_clock::now().time_since_epoch());
}

struct WindowState
{
  TestPeer peer;
  int activeBeat = -1;
  Microseconds flashUntil{};
};

HWND control(HWND window, const wchar_t* kind, const wchar_t* text, int x, int y,
             int width, int height, int id, DWORD style = 0)
{
  const auto child = CreateWindowExW(0, kind, text, WS_CHILD | WS_VISIBLE | style,
    scaled(x), scaled(y), scaled(width), scaled(height), window,
    reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)),
    GetModuleHandleW(nullptr), nullptr);
  SendMessageW(child, WM_SETFONT, reinterpret_cast<WPARAM>(GetStockObject(DEFAULT_GUI_FONT)), TRUE);
  return child;
}

void setLabel(HWND window, int id, const wchar_t* text)
{
  wchar_t previous[128]{};
  GetDlgItemTextW(window, id, previous, 128);
  if (std::wcscmp(previous, text) != 0) SetDlgItemTextW(window, id, text);
}

void showStatus(HWND window, WindowState& ui)
{
  const auto now = tapClock();
  const auto sample = ui.peer.sample();
  ui.peer.taps.expire(now);
  wchar_t text[128]{};
  std::swprintf(text, 128, L"%ls   |   %.3f BPM   |   %zu %ls",
    sample.enabled ? L"Link enabled" : L"Disconnected", sample.bpm, sample.peers,
    sample.peers == 1 ? L"peer" : L"peers");
  setLabel(window, kStatus, text);

  if (const auto bpm = ui.peer.taps.bpm())
    std::swprintf(text, 128, L"Tap estimate: %.2f BPM", *bpm);
  else if (ui.peer.taps.taps() > 0)
    std::swprintf(text, 128, L"Tap estimate: %zu / 3 taps", ui.peer.taps.taps());
  else
    std::swprintf(text, 128, L"Tap estimate: --");
  setLabel(window, kTapStatus, text);
  ShowWindow(GetDlgItem(window, kFeedback), now < ui.flashUntil ? SW_SHOWNA : SW_HIDE);

  const auto beat = sample.enabled ? static_cast<int>(sample.phase) : -1;
  if (beat != ui.activeBeat)
  {
    const auto previous = ui.activeBeat;
    ui.activeBeat = beat;
    for (const auto changed : {previous, beat})
      if (changed >= 0) InvalidateRect(GetDlgItem(window, kFirstBeat + changed), nullptr, FALSE);
  }
}

void showConnection(HWND window, const TestPeer& peer)
{
  SetDlgItemTextW(window, kToggle, peer.enabled() ? L"Disconnect" : L"Reconnect");
  for (const auto id : {kBpmInput, kSetBpm, kBpm90, kBpm120, kBpm140, kTap, kAlign})
    EnableWindow(GetDlgItem(window, id), peer.enabled());
}

void drawBeat(const DRAWITEMSTRUCT& item, int activeBeat)
{
  const auto beat = static_cast<int>(item.CtlID) - kFirstBeat;
  const bool active = beat == activeBeat;
  auto bounds = item.rcItem;
  FillRect(item.hDC, &bounds, GetSysColorBrush(active ? COLOR_HIGHLIGHT : COLOR_WINDOW));
  const auto border = GetSysColorBrush(COLOR_WINDOWTEXT);
  FrameRect(item.hDC, &bounds, border);
  if (beat == 0)
  {
    InflateRect(&bounds, -scaled(2), -scaled(2));
    FrameRect(item.hDC, &bounds, border);
  }
  SetBkMode(item.hDC, TRANSPARENT);
  SetTextColor(item.hDC, GetSysColor(active ? COLOR_HIGHLIGHTTEXT : COLOR_WINDOWTEXT));
  const wchar_t label[] = {static_cast<wchar_t>(L'1' + beat), L'\0'};
  DrawTextW(item.hDC, label, 1, &bounds, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
}

void selectPreset(HWND window, TestPeer& peer, double bpm)
{
  if (!peer.selectTempo(bpm)) return;
  wchar_t text[16]{};
  std::swprintf(text, 16, L"%.0f", bpm);
  SetDlgItemTextW(window, kBpmInput, text);
}

LRESULT CALLBACK windowProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam)
{
  if (message == WM_NCCREATE)
  {
    const auto create = reinterpret_cast<const CREATESTRUCTW*>(lparam);
    SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(create->lpCreateParams));
  }
  const auto ui = reinterpret_cast<WindowState*>(GetWindowLongPtrW(window, GWLP_USERDATA));
  switch (message)
  {
    case WM_CREATE:
    {
      control(window, L"STATIC", L"", 16, 14, 328, 20, kStatus);
      for (int beat = 0; beat < kQuantum; ++beat)
      {
        const wchar_t label[] = {static_cast<wchar_t>(L'1' + beat), L'\0'};
        control(window, L"STATIC", label, 82 + 50 * beat, 40, 44, 28, kFirstBeat + beat, SS_OWNERDRAW);
      }
      control(window, L"STATIC", L"BPM", 16, 82, 41, 22, -1);
      control(window, L"EDIT", L"120", 61, 79, 163, 25, kBpmInput,
        WS_TABSTOP | WS_BORDER | ES_AUTOHSCROLL);
      control(window, L"BUTTON", L"Set BPM", 232, 78, 112, 27, kSetBpm, WS_TABSTOP);
      control(window, L"BUTTON", L"90 BPM", 16, 115, 104, 27, kBpm90, WS_TABSTOP);
      control(window, L"BUTTON", L"120 BPM", 128, 115, 104, 27, kBpm120, WS_TABSTOP);
      control(window, L"BUTTON", L"140 BPM", 240, 115, 104, 27, kBpm140, WS_TABSTOP);
      control(window, L"BUTTON", L"Tap Tempo (Space)", 16, 151, 160, 30, kTap, WS_TABSTOP);
      control(window, L"BUTTON", L"Align Beat", 184, 151, 160, 30, kAlign, WS_TABSTOP);
      control(window, L"STATIC", L"", 16, 191, 238, 20, kTapStatus);
      control(window, L"STATIC", L"Tap", 273, 191, 71, 20, kFeedback, SS_CENTER);
      control(window, L"STATIC", L"", 16, 215, 328, 20, kMessage);
      control(window, L"STATIC", L"Align Beat sets beat 1 for connected Link peers.", 16, 239, 328, 20, -1);
      control(window, L"BUTTON", L"", 16, 265, 328, 29, kToggle, WS_TABSTOP);
      showConnection(window, ui->peer);
      SetTimer(window, 1, 20, nullptr);
      showStatus(window, *ui);
      return 0;
    }
    case WM_DRAWITEM:
      if (wparam >= kFirstBeat && wparam < kFirstBeat + kQuantum)
      {
        drawBeat(*reinterpret_cast<const DRAWITEMSTRUCT*>(lparam), ui->activeBeat);
        return TRUE;
      }
      break;
    case WM_COMMAND:
    {
      const wchar_t* status = L"";
      switch (LOWORD(wparam))
      {
        case kToggle:
          ui->peer.setEnabled(!ui->peer.enabled());
          ui->flashUntil = {};
          showConnection(window, ui->peer);
          break;
        case kBpm90: selectPreset(window, ui->peer, 90); break;
        case kBpm120: selectPreset(window, ui->peer, 120); break;
        case kBpm140: selectPreset(window, ui->peer, 140); break;
        case kBpmInput:
          if (HIWORD(wparam) != EN_CHANGE) return 0;
          break;
        case kSetBpm:
        {
          wchar_t input[33]{};
          const auto edit = GetDlgItem(window, kBpmInput);
          std::optional<double> bpm;
          if (GetWindowTextLengthW(edit) < 33)
          {
            GetWindowTextW(edit, input, 33);
            bpm = parseBpm(std::wstring_view(input));
          }
          if (!bpm || !ui->peer.selectTempo(*bpm))
            status = L"Enter a tempo from 40 to 300, such as 137.5.";
          break;
        }
        case kTap:
        {
          const auto now = tapClock();
          if (ui->peer.tap(now)) ui->flashUntil = now + std::chrono::milliseconds{110};
          break;
        }
        case kAlign:
          if (ui->peer.alignBeat()) status = L"Shared downbeat aligned.";
          break;
        default: return 0;
      }
      setLabel(window, kMessage, status);
      showStatus(window, *ui);
      return 0;
    }
    case WM_TIMER:
      showStatus(window, *ui);
      return 0;
    case WM_DESTROY:
      KillTimer(window, 1);
      PostQuitMessage(0);
      return 0;
  }
  return DefWindowProcW(window, message, wparam, lparam);
}

int runWindow()
{
  SetProcessDPIAware();
  if (const auto screen = GetDC(nullptr))
  {
    dpi = GetDeviceCaps(screen, LOGPIXELSX);
    ReleaseDC(nullptr, screen);
  }
  WindowState ui;
  WNDCLASSW type{};
  type.lpfnWndProc = windowProc;
  type.hInstance = GetModuleHandleW(nullptr);
  type.hCursor = LoadCursorW(nullptr, MAKEINTRESOURCEW(32512));
  type.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_BTNFACE + 1);
  type.lpszClassName = L"HydractrlLinkTestPeer";
  if (!RegisterClassW(&type)) return 1;
  constexpr DWORD style = WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX;
  RECT bounds{0, 0, scaled(360), scaled(310)};
  AdjustWindowRect(&bounds, style, FALSE);
  const auto window = CreateWindowExW(0, type.lpszClassName, L"HYDRACTRL Link Test Peer", style,
    CW_USEDEFAULT, CW_USEDEFAULT, bounds.right - bounds.left, bounds.bottom - bounds.top,
    nullptr, nullptr, type.hInstance, &ui);
  if (!window) return 1;
  ShowWindow(window, SW_SHOW);
  MSG message{};
  while (GetMessageW(&message, nullptr, 0, 0) > 0)
  {
    const auto focus = GetFocus();
    const auto edit = GetDlgItem(window, kBpmInput);
    if (message.message == WM_KEYDOWN && message.wParam == 'A' && focus == edit
        && GetKeyState(VK_CONTROL) < 0)
    {
      SendMessageW(edit, EM_SETSEL, 0, -1);
      continue;
    }
    if ((message.message == WM_KEYDOWN || message.message == WM_KEYUP)
        && (message.wParam == VK_RETURN || (message.wParam == VK_SPACE && focus != edit)))
    {
      if (message.message == WM_KEYDOWN && !(message.lParam & (1L << 30)))
      {
        const auto button = message.wParam == VK_SPACE ? GetDlgItem(window, kTap)
          : focus == edit ? GetDlgItem(window, kSetBpm) : focus;
        if (button && IsWindowEnabled(button)) SendMessageW(button, BM_CLICK, 0, 0);
      }
      continue;
    }
    if (IsDialogMessageW(window, &message)) continue;
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  return 0;
}
#endif
} // namespace

int peerMain(bool pipeMode)
{
  try
  {
    if (pipeMode) return runPipeTest();
#ifdef _WIN32
    return runWindow();
#else
    return 2;
#endif
  }
  catch (const std::exception& error)
  {
    std::cerr << "Link Test Peer: " << error.what() << '\n';
    return 1;
  }
}

#ifdef _WIN32
int WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR arguments, int)
{
  return peerMain(std::string(arguments) == "--pipe");
}
#else
int main(int argc, char** argv)
{
  return peerMain(argc == 2 && std::string(argv[1]) == "--pipe");
}
#endif
