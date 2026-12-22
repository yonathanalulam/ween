#include "YomuRARBridge.h"
#include "Vendor/unrar/raros.hpp"
#include "Vendor/unrar/dll.hpp"
#include <cstdio>
#include <cstring>
#include <string>
#include <filesystem>
#include <algorithm>
#include <stdexcept>
#include <codecvt>
#include <locale>

namespace {
constexpr unsigned long long maxPage = 128ULL * 1024 * 1024;
constexpr unsigned long long maxTotal = 2ULL * 1024 * 1024 * 1024;
struct Context { std::string password, parent; FILE *output = nullptr; unsigned long long written = 0, totalWritten = 0; };
bool safe(const std::string &name) {
  if (name.empty() || name[0] == '/' || name.find('\\') != std::string::npos || name.find(':') != std::string::npos) return false;
  for (const auto &part : std::filesystem::path(name)) if (part == ".." || part == ".") return false;
  return true;
}
bool image(std::string name) {
  auto dot = name.find_last_of('.'); if (dot == std::string::npos) return false;
  name = name.substr(dot + 1); std::transform(name.begin(), name.end(), name.begin(), ::tolower);
  return name == "jpg" || name == "jpeg" || name == "png" || name == "webp" || name == "gif" || name == "avif";
}
int CALLBACK callback(UINT message, LPARAM data, LPARAM first, LPARAM second) {
  auto &context = *reinterpret_cast<Context *>(data);
  if (message == UCM_PROCESSDATA) {
    if (!context.output || second < 0 || context.written + static_cast<unsigned long long>(second) > maxPage || context.totalWritten + static_cast<unsigned long long>(second) > maxTotal) return -1;
    context.written += second; context.totalWritten += second;
    return fwrite(reinterpret_cast<void *>(first), 1, second, context.output) == static_cast<size_t>(second) ? 1 : -1;
  }
  if (message == UCM_NEEDPASSWORD) {
    if (context.password.empty() || second <= static_cast<LPARAM>(context.password.size())) return -1;
    memcpy(reinterpret_cast<void *>(first), context.password.c_str(), context.password.size() + 1); return 1;
  }
  if (message == UCM_NEEDPASSWORDW) {
    try {
      auto wide = std::wstring_convert<std::codecvt_utf8<wchar_t>>().from_bytes(context.password);
      if (wide.empty() || second <= static_cast<LPARAM>(wide.size())) return -1;
      memcpy(reinterpret_cast<void *>(first), wide.c_str(), (wide.size() + 1) * sizeof(wchar_t)); return 1;
    } catch (...) { return -1; }
  }
  if (message == UCM_CHANGEVOLUME || message == UCM_CHANGEVOLUMEW) {
    // UnRAR can locate adjacent multipart files, but never another sandbox path.
    std::error_code error;
    std::string filename;
    try { filename = message == UCM_CHANGEVOLUME ? reinterpret_cast<const char *>(first) : std::wstring_convert<std::codecvt_utf8<wchar_t>>().to_bytes(reinterpret_cast<const wchar_t *>(first)); }
    catch (...) { return -1; }
    auto candidate = std::filesystem::path(filename);
    if (candidate.is_relative()) candidate = std::filesystem::path(context.parent) / candidate;
    auto next = std::filesystem::weakly_canonical(candidate, error);
    if (error || next.parent_path().string() != context.parent) return -1;
    return std::filesystem::is_regular_file(next) ? 1 : -1;
  }
  return 1;
}
std::string reason(int status) {
  if (status == ERAR_MISSING_PASSWORD || status == ERAR_BAD_PASSWORD) return "This archive needs its correct password.";
  if (status == ERAR_EOPEN || status == ERAR_EREAD) return "Could not read the RAR. For multipart comics, import all volumes together.";
  return "The RAR is damaged, unsupported, or exceeds the safe reading limits (" + std::to_string(status) + ").";
}
}
int YomuReadRAR(const char *path, const char *password, const char *destination, char *error, size_t capacity) {
  Context context; HANDLE handle = nullptr;
  try {
    context.password = password ? password : "";
    context.parent = std::filesystem::weakly_canonical(path).parent_path().string();
    RAROpenArchiveDataEx open{}; open.ArcName = const_cast<char *>(path); open.OpenMode = destination ? RAR_OM_EXTRACT : RAR_OM_LIST;
    open.Callback = callback; open.UserData = reinterpret_cast<LPARAM>(&context);
    handle = RAROpenArchiveEx(&open);
    if (!handle || open.OpenResult) throw std::runtime_error(reason(open.OpenResult));
    RARSetPassword(handle, const_cast<char *>(context.password.c_str()));
    int count = 0, entries = 0; unsigned long long total = 0;
    for (;;) {
      RARHeaderDataEx header{}; int status = RARReadHeaderEx(handle, &header);
      if (status == ERAR_END_ARCHIVE) break;
      if (status) throw std::runtime_error(reason(status));
      if (++entries > 4000) throw std::runtime_error("The archive has too many entries.");
      std::string name(header.FileName);
      if (!safe(name) || header.RedirType) throw std::runtime_error("Unsafe archive paths or links are not allowed.");
      bool selected = !(header.Flags & 0x20) && image(name);
      if (selected) {
        if ((header.Flags & RHDF_ENCRYPTED) && context.password.empty()) throw std::runtime_error("This archive needs its password.");
        unsigned long long size = (static_cast<unsigned long long>(header.UnpSizeHigh) << 32) | header.UnpSize;
        total += size;
        if (size > maxPage || total > maxTotal || header.DictSize > 256 * 1024) throw std::runtime_error("The archive exceeds safe page, dictionary, or extraction limits.");
        ++count;
      }
      if (destination && selected) {
        auto output = std::filesystem::path(destination) / name;
        std::filesystem::create_directories(output.parent_path());
        context.written = 0; context.output = fopen(output.c_str(), "wb");
        if (!context.output) throw std::runtime_error("Cannot save the extracted page. Check free space.");
        status = RARProcessFile(handle, RAR_TEST, nullptr, nullptr);
        fclose(context.output); context.output = nullptr;
      } else status = RARProcessFile(handle, RAR_SKIP, nullptr, nullptr);
      if (status) throw std::runtime_error(reason(status));
    }
    RARCloseArchive(handle); return count;
  } catch (const std::exception &exception) {
    if (context.output) fclose(context.output);
    if (handle) RARCloseArchive(handle);
    if (error && capacity) snprintf(error, capacity, "%s", exception.what());
    return -1;
  } catch (...) {
    if (context.output) fclose(context.output);
    if (handle) RARCloseArchive(handle);
    if (error && capacity) snprintf(error, capacity, "This RAR could not be read safely.");
    return -1;
  }
}
