// Optional macOS check of the rendered invitation. The token stays in the test process.
import Foundation
import CoreImage
let data = FileHandle.standardInput.readDataToEndOfFile()
guard let image = CIImage(data: data),
      let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh]),
      let code = detector.features(in: image).first as? CIQRCodeFeature,
      let value = code.messageString else { exit(1) }
print(value)
