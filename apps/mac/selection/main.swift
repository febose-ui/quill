import ApplicationServices
import Cocoa

// Quill mac-selection helper.
//
// Reads one JSON request per line from stdin and writes exactly one JSON
// response per line to stdout (newline-delimited JSON). All work is local via
// the macOS Accessibility API. There is no networking and no model/AI code.

// MARK: - Wire protocol

struct GetSelectionRequest: Decodable {
  let cmd: String
  let text: String?
  let expected: String?
}

struct SelectionResponse: Encodable {
  let text: String
  let start: Int
  let end: Int
}

struct OkResponse: Encodable {
  let ok: Bool
}

struct ErrorResponse: Encodable {
  let error: String
}

// MARK: - Output

/// Encode a value as a single compact JSON line on stdout.
func emit<T: Encodable>(_ value: T) {
  let encoder = JSONEncoder()
  guard let data = try? encoder.encode(value),
        let json = String(data: data, encoding: .utf8) else {
    return
  }
  FileHandle.standardOutput.write(Data((json + "\n").utf8))
}

// MARK: - Accessibility helpers

/// The accessibility element for the application currently in the foreground.
func frontmostApplicationElement() -> AXUIElement? {
  guard let pid = NSWorkspace.shared.frontmostApplication?.processIdentifier else {
    return nil
  }
  return AXUIElementCreateApplication(pid)
}

/// The element with keyboard focus inside the foreground application.
func focusedElement() -> AXUIElement? {
  guard let app = frontmostApplicationElement() else {
    return nil
  }
  var value: CFTypeRef?
  let status = AXUIElementCopyAttributeValue(app, kAXFocusedUIElementAttribute as CFString, &value)
  guard status == .success, let value = value,
        CFGetTypeID(value) == AXUIElementGetTypeID() else {
    return nil
  }
  return unsafeBitCast(value, to: AXUIElement.self)
}

/// Copy a named attribute from an accessibility element.
func copyAttribute(_ attribute: String, from element: AXUIElement) -> CFTypeRef? {
  var value: CFTypeRef?
  let status = AXUIElementCopyAttributeValue(element, attribute as CFString, &value)
  guard status == .success else {
    return nil
  }
  return value
}

/// The selected range as a CFRange (UTF-16 offsets into the element value).
func selectedRange(from element: AXUIElement) -> CFRange? {
  guard let value = copyAttribute(kAXSelectedTextRangeAttribute, from: element),
        CFGetTypeID(value) == AXValueGetTypeID() else {
    return nil
  }
  let axValue = unsafeBitCast(value, to: AXValue.self)
  guard AXValueGetType(axValue) == .cfRange else {
    return nil
  }
  var range = CFRange()
  guard AXValueGetValue(axValue, .cfRange, &range) else {
    return nil
  }
  return range
}

/// The selected text. Falls back to slicing the full value when the app does
/// not expose kAXSelectedTextAttribute directly.
func selectedText(from element: AXUIElement) -> String? {
  if let text = copyAttribute(kAXSelectedTextAttribute, from: element) as? String {
    return text
  }
  guard let fullText = copyAttribute(kAXValueAttribute, from: element) as? String,
        let range = selectedRange(from: element) else {
    return nil
  }
  let units = Array(fullText.utf16)
  let start = max(0, min(range.location, units.count))
  let end = max(start, min(range.location + range.length, units.count))
  return String(decoding: units[start..<end], as: UTF16.self)
}

/// Read the current system-wide selection, or nil if it is unavailable.
func currentSelection() -> SelectionResponse? {
  guard let element = focusedElement(),
        let text = selectedText(from: element),
        let range = selectedRange(from: element) else {
    return nil
  }
  return SelectionResponse(text: text, start: range.location, end: range.location + range.length)
}

/// Replace the current selection with `text`, replacing the selected range.
@discardableResult
func replaceSelection(with text: String) -> Bool {
  guard let element = focusedElement() else {
    return false
  }
  let range = selectedRange(from: element)
  let status = AXUIElementSetAttributeValue(
    element,
    kAXSelectedTextAttribute as CFString,
    text as CFTypeRef
  )
  guard status == .success else {
    return false
  }
  // Writing collapses the selection. Select the new text again so that the next
  // fix replaces it instead of inserting a second copy.
  if let range = range {
    var written = CFRange(location: range.location, length: text.utf16.count)
    if let value = AXValueCreate(.cfRange, &written) {
      AXUIElementSetAttributeValue(element, kAXSelectedTextRangeAttribute as CFString, value)
    }
  }
  return true
}

/// Whether the current selection still holds `expected`. Apps disagree on line
/// endings, so those are compared as one kind.
func selectionStillHolds(_ expected: String) -> Bool {
  guard let element = focusedElement(), let text = selectedText(from: element) else {
    return false
  }
  func normalised(_ value: String) -> String {
    return value
      .replacingOccurrences(of: "\r\n", with: "\n")
      .replacingOccurrences(of: "\r", with: "\n")
  }
  return normalised(text) == normalised(expected)
}

// MARK: - Main loop

while let line = readLine(strippingNewline: true) {
  let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
  guard !trimmed.isEmpty, let data = trimmed.data(using: .utf8) else {
    continue
  }

  let request: GetSelectionRequest
  do {
    request = try JSONDecoder().decode(GetSelectionRequest.self, from: data)
  } catch {
    emit(ErrorResponse(error: "invalid_json"))
    continue
  }

  guard AXIsProcessTrusted() else {
    emit(ErrorResponse(error: "accessibility_not_authorized"))
    continue
  }

  switch request.cmd {
  case "get_selection":
    if let selection = currentSelection() {
      emit(selection)
    } else {
      emit(ErrorResponse(error: "selection_unavailable"))
    }
  case "replace_selection":
    if let text = request.text {
      if let expected = request.expected, !selectionStillHolds(expected) {
        emit(ErrorResponse(error: "selection_changed"))
      } else {
        emit(OkResponse(ok: replaceSelection(with: text)))
      }
    } else {
      emit(ErrorResponse(error: "missing_text"))
    }
  default:
    emit(ErrorResponse(error: "unknown_command"))
  }
}
