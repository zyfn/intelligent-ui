import Dispatch
import Foundation
import IntelligentUICore
import Testing

private func branchTree(_ size: Int) -> [PatchOp] {
    var ops: [PatchOp] = [.createElement(id: 1, type: "col"), .moveNode(id: 1, parentId: 0, index: 0)]
    var group = 1
    for id in 2...size {
        if (id - 2).isMultiple(of: 64) {
            group = id
            ops.append(.createElement(id: id, type: "col"))
            ops.append(.moveNode(id: id, parentId: 1, index: id))
        } else {
            if id.isMultiple(of: 2) {
                ops.append(.createText(id: id, text: "value"))
            } else {
                ops.append(.createElement(id: id, type: "text"))
                ops.append(.setProp(id: id, name: "variant", value: .string("caption")))
            }
            ops.append(.moveNode(id: id, parentId: group, index: id))
        }
    }
    return ops
}

@Test("A retained render snapshot keeps its text and props when a new patch changes one branch")
func retainedSnapshotIsolation() throws {
    var store = VirtualNodeStore()
    let seed = branchTree(4096)
    let applied = store.apply(seed, generation: 1)
    #expect(applied)
    let prior = store
    store.apply(
        [
            .setText(id: 4096, text: "latest"), .setProp(id: 513, name: "variant", value: .string("body")),
            .destroyNode(id: 130),
        ], generation: 2)
    #expect(prior.collectPlainText(nodeId: 4096) == "value")
    #expect(prior.element(for: 513)?.props["variant"] == .string("caption"))
    #expect(store.element(for: 513)?.props["variant"] == .string("body"))
    #expect(store.collectPlainText(nodeId: 4096) == "latest")
    #expect(store.nodeCount == 4096 - 64)
    #expect(prior.nodeCount == 4096)
    #expect(prior.findElements(ofType: "text").count - store.findElements(ofType: "text").count == 32)
    let stale = store.apply([.setText(id: 4096, text: "stale")], generation: 1)
    #expect(!stale)
    var fresh = VirtualNodeStore()
    fresh.apply(seed, generation: 1)
    #expect(fresh == prior)
    for (index, id) in [Int.max, 8193, 192, 63].enumerated() {
        let original = store
        let accepted = store.apply(
            [.createText(id: id, text: "visible"), .moveNode(id: id, parentId: 1, index: 0)],
            generation: 3 + index * 2)
        #expect(accepted)
        #expect(store.collectPlainText(nodeId: id) == "visible")
        #expect(original != store)
        store.apply([.destroyNode(id: id)], generation: 4 + index * 2)
        #expect(store.node(for: id) == nil)
    }
}

@Test("Sparse IDs, holes and reinsertions are indistinguishable from a freshly built store")
func mixedSnapshotStorage() {
    var store = VirtualNodeStore()
    let keys = [
        Int.min, -1, 0, 1, 30, 31, 32, 33, 63, 64, 65, 127, 128, 190, 1023, 1024,
        8192, 16127, 16383, 16384, 16385, 100_000, Int.max,
    ]
    var seed: UInt64 = 0x5eed
    var reference = [Int: String]()
    for turn in 0..<992 {
        let old = store
        let original = reference
        seed = seed &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
        let id = keys[Int((seed >> 17) % UInt64(keys.count))]
        if turn > 960 || seed & 2 == 0 {
            let removing = turn > 960 ? keys[turn % keys.count] : id
            reference.removeValue(forKey: removing)
            store.apply([.destroyNode(id: removing)], generation: turn)
        } else {
            let value = "v-\(turn)"
            reference[id] = value
            store.apply([.createElement(id: id, type: value)], generation: turn)
        }
        #expect(old.nodeCount == original.count)
        #expect(store.nodeCount == reference.count)
        for key in keys {
            let oldValue = old.element(for: key)?.type
            let newValue = store.element(for: key)?.type
            #expect(oldValue == original[key])
            #expect(newValue == reference[key])
        }
        var fresh = VirtualNodeStore()
        fresh.apply(
            reference.keys.sorted(by: >).map {
                .createElement(id: $0, type: reference[$0]!)
            }, generation: turn)
        #expect(store == fresh)
    }
    #expect(store.nodeCount == 0)
}

@inline(never)
private func scanNodes(_ store: VirtualNodeStore, size: Int) -> Int {
    var total = 0
    for id in 1...size {
        guard let node = store.node(for: id) else { continue }
        switch node {
        case .text(let text): total &+= text.text.utf8.count
        case .element(let element): total &+= element.props.count + element.children.count
        }
    }
    return total
}

// Opt-in microbenchmark. Keep the old SwiftUI value alive through the entire
// mutation and also report whole-tree reads so a write win cannot hide a
// regression in traversal. Timing is deliberately not an absolute CI gate.
@Test("Measure one text mutation with a retained prior tree and a complete read pass")
func patchSnapshotBenchmark() throws {
    guard ProcessInfo.processInfo.environment["IUI_MEASURE_STORE"] == "1" else { return }
    func microseconds(_ values: [UInt64], _ p: Double) -> Double {
        let sorted = values.sorted()
        return Double(sorted[Int(ceil(Double(sorted.count) * p)) - 1]) / 1_000
    }
    for size in [64, 1024, 4096, 8192] {
        var writes: [UInt64] = []
        var reads: [UInt64] = []
        var loads: [UInt64] = []
        let ops = branchTree(size)
        var store = VirtualNodeStore()
        for i in 0..<10 {
            let begin = DispatchTime.now().uptimeNanoseconds
            var other = VirtualNodeStore()
            other.apply(ops, generation: 0)
            let end = DispatchTime.now().uptimeNanoseconds
            if i > 0 { loads.append(end - begin) }
            store = other
        }
        var checksum = 0
        for iteration in 0..<340 {
            let key = size - 2 * (iteration % 16)
            let old = store
            let update = [PatchOp.setText(id: key, text: "change-\(iteration)")]
            let start = DispatchTime.now().uptimeNanoseconds
            store.apply(update, generation: iteration + 1)
            let done = DispatchTime.now().uptimeNanoseconds
            withExtendedLifetime(old) { checksum &+= old.nodeCount }
            if iteration >= 40 { writes.append(done - start) }
            if iteration.isMultiple(of: 4) {
                let before = DispatchTime.now().uptimeNanoseconds
                checksum &+= scanNodes(store, size: size)
                let after = DispatchTime.now().uptimeNanoseconds
                if iteration >= 40 { reads.append(after - before) }
            }
        }
        #expect(store.generation == 340)
        #expect(checksum > size * 340)
        let row: [String: Double] = [
            "nodes": Double(size), "writes": Double(writes.count), "reads": Double(reads.count),
            "loadP50": microseconds(loads, 0.5), "writeP50": microseconds(writes, 0.5),
            "writeP95": microseconds(writes, 0.95), "scanP50": microseconds(reads, 0.5),
            "scanP95": microseconds(reads, 0.95), "checksum": Double(checksum),
        ]
        let json = try JSONSerialization.data(withJSONObject: row, options: [.sortedKeys])
        print("store-microseconds " + String(decoding: json, as: UTF8.self))
    }
}
