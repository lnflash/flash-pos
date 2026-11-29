require 'google/apis/androidpublisher_v3'
require 'googleauth'
require 'json'
require 'net/http'
require 'stringio'

publisher = Google::Apis::AndroidpublisherV3
service = publisher::AndroidPublisherService.new
service.authorization = Google::Auth::ServiceAccountCredentials.make_creds(
  json_key_io: StringIO.new(ENV.fetch('GOOGLE_PLAY_JSON_KEY')),
  scope: 'https://www.googleapis.com/auth/androidpublisher'
)
package = 'com.flash_pos'
dir = ENV.fetch('RUNNER_TEMP')
sha256 = '7f43d7633f2fcb276ec044ab96148fdc4a636d4f94c09b0000141177a13496ff'
notes = 'Accept Bitcoin, USDT on Ethereum, and eCash from compatible cards and phone wallets. See the full card debit before approval, follow supported payments to wallet credit, and find sales across payment methods in one history. A paired Fedimint Card Till can sweep proceeds to your Flash account.'
def edit_scoped(service, package)
  edit = service.insert_edit(package)
  begin
    yield(edit.id)
  ensure
    begin
      service.delete_edit(package, edit.id)
    rescue Google::Apis::ClientError => error
      raise unless [400, 404, 410].include?(error.status_code) # A committed edit is already closed.
    end
  end
end
def released?(releases)
  releases.size == 1 && releases.first.status == 'completed' &&
    releases.first.user_fraction.nil? && releases.first.version_codes.map(&:to_s) == ['40']
end

edit_scoped(service, package) do |id|
  releases = Array(service.get_edit_track(package, id, 'production').releases)
  next if released?(releases)
  abort 'Production changed since the preflight' unless releases.size == 1 &&
    releases.first.status == 'completed' && releases.first.version_codes.map(&:to_s) == ['38']
  url = URI("https://androidpublisher.googleapis.com/androidpublisher/v3/applications/#{package}/dataSafety")
  req = Net::HTTP::Post.new(url)
  req['Authorization'] = "Bearer #{service.authorization.fetch_access_token!.fetch('access_token')}"
  req.content_type = 'application/json'
  req.body = JSON.generate(safetyLabels: File.read(File.join(dir, 'disclosure.csv'), encoding: 'UTF-8'))
  answer = Net::HTTP.start(url.host, url.port, use_ssl: true) { |client| client.request(req) }
  abort "Play rejected Data safety (#{answer.code}): #{JSON.parse(answer.body).dig('error','message')}" unless answer.is_a?(Net::HTTPSuccess)
  puts 'Play accepted the corrected Data safety declaration.'
  bundle = Array(service.list_edit_bundles(package, id).bundles).find { |b| b.version_code.to_s == '40' }
  bundle ||= service.upload_edit_bundle(package, id, upload_source: File.join(dir, 'release.aab'),
                                        content_type: 'application/octet-stream')
  abort 'Play bundle digest or version differs' unless bundle.version_code.to_s == '40' && bundle.sha256 == sha256
  release = Google::Apis::AndroidpublisherV3::TrackRelease.new(
    name: '2.7.0', status: 'completed', version_codes: [40],
    release_notes: [Google::Apis::AndroidpublisherV3::LocalizedText.new(language: 'en-US', text: notes)])
  service.update_edit_track(package, id, 'production', Google::Apis::AndroidpublisherV3::Track.new(track: 'production', releases: [release]))
  service.validate_edit(package, id)
  service.commit_edit(package, id, changes_not_sent_for_review: false)
end
edit_scoped(service, package) do |id|
  track = service.get_edit_track(package, id, 'production')
  abort 'Cannot verify full rollout for build 40' unless released?(Array(track.releases))
  puts 'Google Play production readback: 2.7.0 (40), 100% rollout requested.'
end
