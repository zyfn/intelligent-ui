import XCTest

/// The test harness supplies an ephemeral localhost demo server. A developer's
/// default host must never receive prompts from the UI suite.
@MainActor
final class IUIChatUITests: XCTestCase {
    private func launch(_ prompt: String, theme: String) throws -> XCUIApplication {
        continueAfterFailure = false
        guard let value = ProcessInfo.processInfo.environment["IUI_CHAT_DEMO_PORT"] else {
            throw XCTSkip("Run the local demo test harness to provide IUI_CHAT_DEMO_PORT")
        }
        let port = try XCTUnwrap(UInt16(value))
        XCTAssertGreaterThan(port, 0)
        let app = XCUIApplication()
        app.launchArguments = [
            "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN",
            "--server-url", "http://127.0.0.1:\(port)", "--color-scheme", theme, "--send-prompt", prompt,
        ]
        app.launch()
        return app
    }

    private func keep(_ name: String) {
        let file = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        file.name = name
        file.lifetime = .keepAlways
        add(file)
    }

    private func expectText(_ text: String, in app: XCUIApplication, timeout: TimeInterval = 5) {
        let target = app.staticTexts.matching(
            NSPredicate(
                format: "label CONTAINS %@ OR label CONTAINS %@",
                text, text.replacingOccurrences(of: " ", with: "\u{00a0}"))
        ).firstMatch
        XCTAssertTrue(target.waitForExistence(timeout: timeout), "\(text)\n\(app.debugDescription)")
    }

    func testRoomComparison() throws {
        let app = try launch("我偏爱湖景。两家选一家，住两晚算上押金，¥2,700 够吗？三晚呢？", theme: "light")
        expectText("示例报价", in: app, timeout: 25)
        expectText("两家都够", in: app)
        expectText("¥2,440", in: app)
        expectText("¥1,790", in: app)
        keep("ChatTwo")
        let third = app.buttons.matching(NSPredicate(format: "label MATCHES %@", #"3\s*晚"#)).firstMatch
        XCTAssertTrue(third.waitForExistence(timeout: 3), app.debugDescription)
        third.tap()
        expectText("只有庭院房在预算内", in: app)
        expectText("¥3,520", in: app)
        expectText("¥2,580", in: app)
        expectText("3 晚合计", in: app)
        expectText("含清洁费和可退押金", in: app)
        let condition = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "示例报价")).firstMatch
        let firstCost = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "¥3,520")).firstMatch
        XCTAssertLessThan(condition.frame.maxY, firstCost.frame.minY)
        expectText("余 ¥120", in: app)
        expectText("超出 ¥820", in: app)
        keep("ChatThree")
        let hold = app.buttons["预留可退押金"]
        XCTAssertTrue(hold.exists, app.debugDescription)
        hold.tap()
        expectText("到店另备押金", in: app)
        expectText("¥3,320", in: app)
        expectText("¥2,480", in: app)
        expectText("余 ¥220", in: app)
        keep("ChatUnreserved")
        let slider = app.descendants(matching: .any).matching(
            NSPredicate(
                format: "label CONTAINS %@ OR label CONTAINS %@", "Adjust from", "调整范围"
            )
        ).firstMatch
        XCTAssertTrue(slider.waitForExistence(timeout: 3), app.debugDescription)
        let thumb = slider.coordinate(withNormalizedOffset: CGVector(dx: 0.43, dy: 0.50))
        let low = slider.coordinate(withNormalizedOffset: CGVector(dx: 0.18, dy: 0.50))
        thumb.press(forDuration: 0.1, thenDragTo: low)
        expectText("两家都超出预算", in: app)
        XCTAssertLessThan(Int(slider.value as? String ?? "") ?? 5000, 2480)
        expectText("¥2,480", in: app)
        keep("ChatLow")
        let high = slider.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.50))
        low.press(forDuration: 0.1, thenDragTo: high)
        expectText("两家都够", in: app)
        XCTAssertGreaterThanOrEqual(Int(slider.value as? String ?? "") ?? 0, 3320)
        expectText("¥3,320", in: app)
        keep("ChatHigh")
        let reveal = app.buttons["费用明细"]
        XCTAssertTrue(reveal.exists, app.debugDescription)
        reveal.tap()
        expectText("住宿合计", in: app)
        expectText("一次清洁费", in: app)
        let contract = app.buttons["收起明细"]
        XCTAssertTrue(contract.exists)
        if !app.staticTexts["另备押金"].isHittable { app.swipeUp() }
        XCTAssertTrue(app.staticTexts["另备押金"].isHittable, app.debugDescription)
        keep("ChatFees")
        contract.tap()
        XCTAssertFalse(app.staticTexts["住宿合计"].exists)
    }

    func testAddingAndCheckingAnItem() throws {
        let app = try launch("给我一份出发前的随身清单，要能补记，也能逐项划掉。", theme: "light")
        let add = app.buttons["添加"]
        XCTAssertTrue(add.waitForExistence(timeout: 20), app.debugDescription)
        XCTAssertFalse(add.isEnabled)
        let input = app.textFields.matching(NSPredicate(format: "placeholderValue CONTAINS %@", "带一把伞")).firstMatch
        XCTAssertTrue(input.exists, app.debugDescription)
        let finish = app.buttons["chat.finish-editing"]
        let composer = app.descendants(matching: .any)["chat.compose"]
        XCTAssertTrue(composer.exists, app.debugDescription)
        composer.tap()
        composer.typeText("BRB")
        XCTAssertTrue(composer.exists)
        input.tap()
        input.typeText("USB")
        XCTAssertTrue(finish.waitForExistence(timeout: 4), app.debugDescription)
        XCTAssertFalse(composer.exists)
        XCTAssertTrue(add.wait(for: \.isEnabled, toEqual: true, timeout: 5))
        keep("PackingEntered")
        add.tap()
        let item = app.buttons["USB"]
        XCTAssertTrue(item.waitForExistence(timeout: 5), app.debugDescription)
        XCTAssertTrue(add.wait(for: \.isEnabled, toEqual: false, timeout: 5))
        expectText("还剩 3", in: app)
        item.tap()
        expectText("还剩 2", in: app)
        XCTAssertTrue(input.isHittable)
        XCTAssertTrue(add.isHittable)
        if app.keyboards.firstMatch.exists {
            XCTAssertLessThanOrEqual(input.frame.maxY, app.keyboards.firstMatch.frame.minY)
        }
        keep("PackingChecked")
        input.tap()
        input.typeText("USB")
        expectText("清单里已经有这一项", in: app)
        XCTAssertFalse(add.isEnabled)
        XCTAssertEqual(app.buttons.matching(identifier: "USB").count, 1)
        let warning = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "清单里已经有这一项")).firstMatch
        XCTAssertTrue(warning.isHittable)
        XCTAssertLessThanOrEqual(warning.frame.maxY, input.frame.minY)
        if app.keyboards.firstMatch.exists {
            XCTAssertLessThanOrEqual(add.frame.maxY, app.keyboards.firstMatch.frame.minY)
        }
        keep("PackingDuplicate")
        finish.tap()
        XCTAssertTrue(composer.waitForExistence(timeout: 4))
        XCTAssertFalse(finish.exists)
        XCTAssertEqual(composer.value as? String, "BRB")
        expectText("清单里已经有这一项", in: app)
        keep("PackingFinished")
        input.tap()
        input.typeText(XCUIKeyboardKey.delete.rawValue)
        XCTAssertTrue(add.wait(for: \.isEnabled, toEqual: true, timeout: 5))
        XCTAssertFalse(warning.exists)
        XCTAssertEqual(input.value as? String, "US")
        keep("PackingCorrected")
    }

    func testChartDetail() throws {
        let app = try launch("Build an interactive weekend trip budget estimator with sliders, breakdown table, and chart",
                             theme: "light")
        let chart = app.descendants(matching: .any)["iui.chart"]
        XCTAssertTrue(chart.waitForExistence(timeout: 30), app.debugDescription)
        if !chart.isHittable { app.swipeUp() }
        XCTAssertTrue(chart.isHittable, app.debugDescription)
        let values = app.buttons["查看图表数据"]
        XCTAssertFalse(values.exists)
        keep("BudgetChart")
        chart.press(forDuration: 1.0)
        XCTAssertTrue(values.waitForExistence(timeout: 4), app.debugDescription)
        XCTAssertTrue(values.isHittable, app.debugDescription)
        values.tap()
        expectText("数据明细", in: app)
        let close = app.buttons["关闭图表"]
        XCTAssertTrue(close.exists, app.debugDescription)
        for label in ["Lodging", "Dining", "Transit", "630", "390", "290"] {
            XCTAssertTrue(app.staticTexts[label].exists, "\(label)\n\(app.debugDescription)")
        }
        keep("BudgetValues")
        close.tap()
        XCTAssertTrue(chart.waitForExistence(timeout: 4))
        XCTAssertFalse(values.exists)
        XCTAssertFalse(close.exists)
    }

    func testReadingStudy() throws {
        let app = try launch("同一张桌子，白天和晚上看起来为什么不一样？让我自己切换看看。", theme: "dark")
        expectText("两幅示意图", in: app, timeout: 25)
        expectText("杯影往右延伸", in: app)
        keep("ChatMorning")
        app.buttons["入夜"].tap()
        expectText("亮处集中在书脊两侧", in: app)
        keep("ChatEvening")
        app.buttons["上午"].tap()
        expectText("杯影往右延伸", in: app)
        keep("ChatReturned")
    }
}
