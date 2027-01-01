import XCTest

final class AuditFixtureTests: XCTestCase {
    @MainActor
    func testOfflineAudit() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        let status = app.staticTexts["audit-status"]
        XCTAssertTrue(status.waitForExistence(timeout: 15))

        for phase in ["Start", "Filter", "PASS"] {
            let predicate = NSPredicate(format: "label BEGINSWITH %@ OR label BEGINSWITH 'FAIL'", phase)
            let ready = XCTNSPredicateExpectation(predicate: predicate, object: status)
            let outcome = XCTWaiter.wait(for: [ready], timeout: 55)
            let message = status.label
            print("WebKit fixture: \(message)")
            let image = XCTAttachment(screenshot: app.screenshot())
            image.name = phase
            image.lifetime = .keepAlways
            add(image)
            XCTAssertEqual(outcome, .completed, message)
            XCTAssertTrue(message.hasPrefix(phase), message)
            if phase == "PASS" { break }

            // A real simulator tap exercises the extension's trusted input checks.
            let point = message.split(separator: " ").dropFirst().compactMap { Double($0) }
            XCTAssertEqual(point.count, 2, message)
            let offset = CGVector(dx: point[0], dy: point[1])
            app.webViews.firstMatch.coordinate(withNormalizedOffset: offset).tap()
        }
    }
}
