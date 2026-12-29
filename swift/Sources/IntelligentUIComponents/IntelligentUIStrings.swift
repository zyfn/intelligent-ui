import Foundation

/// Localizable UI chrome strings for `IntelligentUIComponents`.
///
/// Defaults to `.chinese` (`.default`), ships a built-in `.english` preset,
/// and supports full memberwise overrides for any host language.
public struct IntelligentUIStrings: Sendable, Equatable {
    public var tableHorizontalScrollHintTemplate: String
    public var tableExpand: String
    public var tableClose: String
    public var mapClose: String
    public var mapFitAll: String
    public var mapExpand: String
    public var mapAllGroups: String
    public var mapFilterGroups: String
    public var mapPlacesList: String
    public var chartLeftAxis: String
    public var chartRightAxis: String
    public var chartNoData: String
    public var chartExpand: String
    public var chartClose: String
    public var selectPlaceholder: String
    public var selectSearchPlaceholder: String
    public var selectClear: String
    public var selectDone: String
    public var dateClear: String
    public var imageUnavailable: String
    public var buttonLoading: String
    public var checked: String
    public var unchecked: String

    public init(
        tableHorizontalScrollHintTemplate: String = "左右滑动查看完整表格（共 {count} 列）",
        tableExpand: String = "展开表格",
        tableClose: String = "关闭表格",
        mapClose: String = "关闭地图",
        mapFitAll: String = "显示全部地点",
        mapExpand: String = "展开地图",
        mapAllGroups: String = "全部",
        mapFilterGroups: String = "筛选地点分组",
        mapPlacesList: String = "地点列表",
        chartLeftAxis: String = "左轴",
        chartRightAxis: String = "右轴",
        chartNoData: String = "暂无图表数据",
        chartExpand: String = "展开图表",
        chartClose: String = "关闭图表",
        selectPlaceholder: String = "请选择…",
        selectSearchPlaceholder: String = "搜索选项…",
        selectClear: String = "清除",
        selectDone: String = "完成",
        dateClear: String = "清除日期",
        imageUnavailable: String = "图片暂不可用",
        buttonLoading: String = "加载中",
        checked: String = "已勾选",
        unchecked: String = "未勾选"
    ) {
        self.tableHorizontalScrollHintTemplate = tableHorizontalScrollHintTemplate
        self.tableExpand = tableExpand
        self.tableClose = tableClose
        self.mapClose = mapClose
        self.mapFitAll = mapFitAll
        self.mapExpand = mapExpand
        self.mapAllGroups = mapAllGroups
        self.mapFilterGroups = mapFilterGroups
        self.mapPlacesList = mapPlacesList
        self.chartLeftAxis = chartLeftAxis
        self.chartRightAxis = chartRightAxis
        self.chartNoData = chartNoData
        self.chartExpand = chartExpand
        self.chartClose = chartClose
        self.selectPlaceholder = selectPlaceholder
        self.selectSearchPlaceholder = selectSearchPlaceholder
        self.selectClear = selectClear
        self.selectDone = selectDone
        self.dateClear = dateClear
        self.imageUnavailable = imageUnavailable
        self.buttonLoading = buttonLoading
        self.checked = checked
        self.unchecked = unchecked
    }

    public static let chinese = IntelligentUIStrings()

    public static let english = IntelligentUIStrings(
        tableHorizontalScrollHintTemplate: "Swipe horizontally to view all {count} columns",
        tableExpand: "Expand table",
        tableClose: "Close table",
        mapClose: "Close map",
        mapFitAll: "Fit all places",
        mapExpand: "Expand map",
        mapAllGroups: "All",
        mapFilterGroups: "Filter groups",
        mapPlacesList: "Places",
        chartLeftAxis: "Left axis",
        chartRightAxis: "Right axis",
        chartNoData: "No chart data",
        chartExpand: "Expand chart",
        chartClose: "Close chart",
        selectPlaceholder: "Select...",
        selectSearchPlaceholder: "Search...",
        selectClear: "Clear",
        selectDone: "Done",
        dateClear: "Clear date",
        imageUnavailable: "Image unavailable",
        buttonLoading: "Loading",
        checked: "Checked",
        unchecked: "Unchecked"
    )

    public static let `default` = chinese

    // Additional assistive descriptions are computed. Keep the stored
    // layout and existing public initializer stable for host applications.
    private var usesChineseHints: Bool {
        if self == .chinese { return true }
        if self == .english { return false }
        return Locale.current.language.languageCode?.identifier == "zh"
    }

    var invalidInput: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.input.invalid",
            value: usesChineseHints ? "请检查输入的内容" : "Check this entry", table: nil)
    }

    var chartValues: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.chart.values",
            value: usesChineseHints ? "查看图表数据" : "Inspect chart data", table: nil)
    }

    var chartDataHeading: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.chart.dataHeading",
            value: usesChineseHints ? "数据明细" : "Values", table: nil)
    }

    var chartCategory: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.chart.category",
            value: usesChineseHints ? "项目" : "Category", table: nil)
    }

    var chartMissing: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.chart.missing",
            value: usesChineseHints ? "横线表示没有数值，零会单独列出。" : "A dash means no value. Zeros are shown explicitly.", table: nil)
    }

    func chartPageLabel(next: Bool) -> String {
        if next {
            return Bundle.main.localizedString(forKey: "IntelligentUI.chart.next",
                value: usesChineseHints ? "下一页数据" : "Next rows", table: nil)
        }
        return Bundle.main.localizedString(forKey: "IntelligentUI.chart.previous",
            value: usesChineseHints ? "上一页数据" : "Previous rows", table: nil)
    }

    var mapSketch: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.map.schematic",
            value: usesChineseHints ? "虚线为示意" : "Schematic route", table: nil)
    }

    var mapUnverified: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.map.unverified",
            value: usesChineseHints ? "路线未确认" : "Route unverified", table: nil)
    }

    var mapStart: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.map.start",
            value: usesChineseHints ? "起" : "A", table: nil)
    }

    var mapEnd: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.map.end",
            value: usesChineseHints ? "终" : "B", table: nil)
    }

    var controlRefreshed: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.control.refreshed",
            value: usesChineseHints ? "内容已刷新，请再操作一次" : "Content refreshed. Try again.", table: nil)
    }

    var sliderRange: String {
        Bundle.main.localizedString(forKey: "IntelligentUI.slider.range",
            value: usesChineseHints ? "调整范围 {min} 至 {max}" : "Adjust from {min} to {max}", table: nil)
    }

    // Linguistic units used only to discourage breaks inside short quantities.
    // Long sentences, identifiers and the original exported text are untouched.
    static let quantityWords = "人民币|美元|欧元|英镑|日元|小时|分钟|分|公里|厘米|毫米|千米|公斤|千克|毫升|平方|元|晚|人|件|杯|盒|份|天|日|月|年|周|次|张|岁|秒|米|克|升|个|组|票|站|号|点|层|间|位|种|条"

    public func tableScrollHint(columns: Int) -> String {
        tableHorizontalScrollHintTemplate.replacingOccurrences(of: "{count}", with: "\(columns)")
    }
}
