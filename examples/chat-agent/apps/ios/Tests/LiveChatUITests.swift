import XCTest
import UIKit

/// Opt-in integration test against the configured live server.
@MainActor
final class LiveChatUITests: XCTestCase {
    func testWeatherThroughNativeChat() throws {
        guard ProcessInfo.processInfo.environment["OPENUI_PI_LIVE_SMOKE"] == "1" else {
            throw XCTSkip("Set OPENUI_PI_LIVE_SMOKE=1 for the live integration test")
        }
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.staticTexts["有什么可以帮你？"].waitForExistence(timeout: 20), app.debugDescription)
        let model = app.buttons.matching(NSPredicate(format: "label CONTAINS 'gpt-6.1-terra'")).firstMatch
        XCTAssertTrue(model.waitForExistence(timeout: 15), app.debugDescription)
        let prompt = "查一下东京未来一周的天气，带什么衣服合适？"
        let input = app.textViews["消息输入框"]
        XCTAssertTrue(input.waitForExistence(timeout: 15), app.debugDescription)
        input.tap()
        UIPasteboard.general.string = prompt
        input.press(forDuration: 1.2)
        let paste = app.menuItems.matching(NSPredicate(format: "label == 'Paste' OR label == '粘贴'")).firstMatch
        XCTAssertTrue(paste.waitForExistence(timeout: 5), app.debugDescription)
        paste.tap()
        XCTAssertEqual(input.value as? String, prompt)
        let send = app.buttons["发送消息"]
        XCTAssertTrue(send.waitForExistence(timeout: 10))
        XCTAssertTrue(send.isEnabled)
        send.tap()
        print("LIVE_WEATHER_SENT")
        let busy = app.buttons["正在处理消息"]
        XCTAssertTrue(busy.waitForExistence(timeout: 20), app.debugDescription)
        let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: busy)
        XCTAssertEqual(XCTWaiter.wait(for: [done], timeout: 420), .completed, "生成未完成")
        XCTAssertNotEqual(input.value as? String, prompt, "请求失败时输入框会恢复草稿")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Tokyo' OR label CONTAINS '东京'")).firstMatch.waitForExistence(timeout: 15), app.debugDescription)
        print("LIVE_WEATHER_FINISHED")
        let capture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        capture.name = "live-weather-after-response"
        capture.lifetime = .keepAlways
        add(capture)
    }
}
