require 'json'
Pod::Spec.new do |s|
  s.name = 'YomuNative'
  s.version = '1.0.0'
  s.summary = 'Native iOS services for the Yomu comic reader'
  s.homepage = 'https://github.com/yonathanalulam/ween'
  s.license = { :type => 'Custom', :file => 'Vendor/unrar/license.txt' }
  s.author = 'Ween'
  s.source = { :git => 'https://github.com/yonathanalulam/ween.git' }
  s.platform = :ios, '15.1'
  s.swift_version = '5.0'
  s.static_framework = true
  sources = JSON.parse(File.read(File.join(__dir__, 'Vendor/unrar/sources.json')))
  s.source_files = ['*.swift', 'YomuRARBridge.{h,cpp}', 'Vendor/unrar/*.hpp'] + sources.map { |f| "Vendor/unrar/#{f}" }
  s.public_header_files = 'YomuRARBridge.h'
  s.private_header_files = 'Vendor/unrar/*.hpp'
  s.resource_bundles = { 'YomuNative_Privacy' => ['PrivacyInfo.xcprivacy'] }
  s.frameworks = ['UIKit', 'PDFKit', 'ImageIO', 'WebKit', 'Network']
  s.libraries = ['c++', 'z']
  s.dependency 'ExpoModulesCore'
  s.dependency 'ZIPFoundation', '~> 0.9.20'
  s.dependency 'PLzmaSDK/Swift', '= 1.5.1'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) RARDLL _FILE_OFFSET_BITS=64 _LARGEFILE_SOURCE',
    'HEADER_SEARCH_PATHS' => '$(inherited) "$(PODS_TARGET_SRCROOT)/Vendor/unrar"'
  }
end
