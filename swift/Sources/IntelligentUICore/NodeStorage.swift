/// Reconciler IDs start at one and are normally dense. A published render
/// snapshot shares its pages with the next generation until a patch writes
/// a particular page. Keep sparse or very large IDs in a bounded dictionary
/// so a single large key can never cause a proportional allocation.
struct NodeStorage: Sendable, Equatable {
    private static let bits = 5
    private static let limit = 16_384
    private static let mask = (1 << bits) - 1

    private var pages: [[VirtualNode?]] = []
    private var sparse: [Int: VirtualNode] = [:]
    private(set) var count = 0

    subscript(id: Int) -> VirtualNode? {
        get {
            guard (0..<Self.limit).contains(id) else { return sparse[id] }
            let page = id >> Self.bits
            let slot = id & Self.mask
            guard page < pages.count, slot < pages[page].count else { return nil }
            return pages[page][slot]
        }
        set {
            guard let value = newValue else {
                removeValue(forKey: id)
                return
            }
            guard (0..<Self.limit).contains(id) else {
                if sparse.updateValue(value, forKey: id) == nil { count += 1 }
                return
            }
            let page = id >> Self.bits
            let slot = id & Self.mask
            while pages.count <= page { pages.append([]) }
            if slot >= pages[page].count {
                let missing = slot - pages[page].count
                if missing > 0 { pages[page].append(contentsOf: repeatElement(nil, count: missing)) }
                pages[page].append(value)
                count += 1
            } else {
                if pages[page][slot] == nil { count += 1 }
                pages[page][slot] = value
            }
        }
    }

    mutating func removeValue(forKey id: Int) {
        guard (0..<Self.limit).contains(id) else {
            if sparse.removeValue(forKey: id) != nil { count -= 1 }
            return
        }
        let page = id >> Self.bits
        let slot = id & Self.mask
        guard page < pages.count, slot < pages[page].count, pages[page][slot] != nil else { return }
        pages[page][slot] = nil
        count -= 1
        // Canonical trailing boundaries make independently constructed
        // snapshots compare equal, regardless of their deletion history.
        while let last = pages[page].last, last == nil { pages[page].removeLast() }
        while pages.last?.isEmpty == true { pages.removeLast() }
    }

    var sortedIDs: [Int] {
        var ordered: [Int] = []
        ordered.reserveCapacity(count)
        for page in pages {
            for case let node? in page { ordered.append(node.id) }
        }
        guard !sparse.isEmpty else { return ordered }
        ordered.append(contentsOf: sparse.keys)
        return ordered.sorted()
    }
}
