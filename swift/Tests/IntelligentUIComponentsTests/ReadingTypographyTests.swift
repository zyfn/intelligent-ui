import Foundation
import Testing
@testable import IntelligentUIComponents

@Test("Short quantities stay attached without rewriting identifiers, code, URLs or decimal values")
func readingUnitsAndTimes() {
    #expect(ReadingTypography.display("9 GB") == "9\u{00a0}GB")
    #expect(ReadingTypography.display("6 小时") == "6\u{00a0}小时")
    #expect(ReadingTypography.display("06:08 → 07:38") == "06:08\u{00a0}\u{2060}→\u{2060}\u{00a0}07:38")
    #expect(ReadingTypography.display("¥1280/晚") == "¥1,280\u{2060}/\u{2060}晚")
    #expect(ReadingTypography.display("¥74.50") == "¥74.50")
    #expect(ReadingTypography.display("¥1,280") == "¥1,280")
    #expect(ReadingTypography.display("¥123456.00") == "¥123,456.00")
    #expect(ReadingTypography.display("M-1280 2026") == "M-1280 2026")
    #expect(ReadingTypography.display("`9 GB`") == "`9 GB`")
    #expect(ReadingTypography.display("https://example.org/¥1280") == "https://example.org/¥1280")
    #expect(ReadingTypography.display("[9 GB](#9)") == "[9 GB](#9)")
    #expect(ReadingTypography.display("浦东机场 T2") == "浦东机\u{2060}场\u{00A0}T2")
    #expect(ReadingTypography.groupedAmount("012345") == "012345")
}

@Test("A short adjustment wraps before the operation with its qualifier and amount intact")
func attachedAdjustments() {
    let actual = ReadingTypography.display("每场 240 元 − 优惠 30 元")
    #expect(actual == "每场 240\u{a0}元 −\u{a0}优\u{2060}惠\u{a0}30\u{a0}元")
    #expect(ReadingTypography.display("x − y = 30") == "x − y = 30")
}
