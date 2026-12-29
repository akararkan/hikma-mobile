// =========================================================
// AppUpdateModule — Google Play in-app updates for Nibras
// (docs/update/BRIEF.md 4.5).
//
// A thin bridge, no policy: the JS side (features/update) decides WHEN
// and WHICH flow from the server's version policy. This module only
//   getUpdateInfo   asks Play: is an update offered to this device, and
//                   may it be started as FLEXIBLE / IMMEDIATE? Also reports a
//                   finished flexible download and an unfinished immediate one.
//   startFlexible   Play's small consent dialog, then a background download
//                   (events: onUpdateProgress, onUpdateDownloaded, onUpdateFailed)
//   startImmediate  Play's full-screen update
//   completeUpdate  install a downloaded flexible update (the app restarts)
//
// Play's own priority number and "days since update" are DELIBERATELY not
// read: the server policy is the single source of truth, so iOS, Android
// and web behave the same.
//
// Every failure (no Play services, sideloaded APK, AppGallery, emulator)
// is an answer, never a crash: the JS side then uses the store link.
// =========================================================
package expo.modules.appupdate

import android.app.Activity
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val REQUEST_CODE = 7421

class AppUpdateModule : Module() {
  private var manager: AppUpdateManager? = null
  private var pending: Promise? = null
  private var listener: InstallStateUpdatedListener? = null

  private fun manager(): AppUpdateManager? {
    manager?.let { return it }
    val context = appContext.reactContext ?: return null
    return try {
      AppUpdateManagerFactory.create(context).also { manager = it }
    } catch (e: Throwable) {
      null
    }
  }

  private fun availabilityName(info: AppUpdateInfo): String = when (info.updateAvailability()) {
    UpdateAvailability.UPDATE_AVAILABLE -> "available"
    UpdateAvailability.UPDATE_NOT_AVAILABLE -> "none"
    UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS -> "in_progress"
    else -> "unknown"
  }

  private fun installStatusName(info: AppUpdateInfo): String = when (info.installStatus()) {
    InstallStatus.PENDING -> "pending"
    InstallStatus.DOWNLOADING -> "downloading"
    InstallStatus.DOWNLOADED -> "downloaded"
    InstallStatus.INSTALLING -> "installing"
    InstallStatus.INSTALLED -> "installed"
    InstallStatus.FAILED -> "failed"
    InstallStatus.CANCELED -> "canceled"
    InstallStatus.UNKNOWN -> "unknown"
    else -> "none"
  }

  private fun ensureListener(m: AppUpdateManager) {
    if (listener != null) return
    val l = InstallStateUpdatedListener { state ->
      when (state.installStatus()) {
        InstallStatus.DOWNLOADING -> sendEvent(
          "onUpdateProgress",
          mapOf("bytesDownloaded" to state.bytesDownloaded(), "totalBytes" to state.totalBytesToDownload()),
        )
        InstallStatus.DOWNLOADED -> sendEvent("onUpdateDownloaded", mapOf<String, Any?>())
        InstallStatus.FAILED, InstallStatus.CANCELED -> sendEvent("onUpdateFailed", mapOf<String, Any?>())
        else -> {}
      }
    }
    listener = l
    m.registerListener(l)
  }

  private fun start(type: Int, promise: Promise) {
    val m = manager()
    val activity = appContext.currentActivity
    if (m == null || activity == null) {
      promise.resolve("failed")
      return
    }
    if (pending != null) {
      promise.resolve("failed")
      return
    }
    m.appUpdateInfo
      .addOnSuccessListener { info ->
        try {
          if (type == AppUpdateType.FLEXIBLE) ensureListener(m)
          val allowed = info.isUpdateTypeAllowed(type)
          val resumable = type == AppUpdateType.IMMEDIATE &&
            info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
          if (!allowed && !resumable) {
            promise.resolve("failed")
            return@addOnSuccessListener
          }
          pending = promise
          val started = m.startUpdateFlowForResult(info, activity, AppUpdateOptions.newBuilder(type).build(), REQUEST_CODE)
          if (!started) {
            pending = null
            promise.resolve("failed")
          }
        } catch (e: Throwable) {
          pending = null
          promise.resolve("failed")
        }
      }
      .addOnFailureListener {
        promise.resolve("failed")
      }
  }

  override fun definition() = ModuleDefinition {
    Name("AppUpdate")

    Events("onUpdateProgress", "onUpdateDownloaded", "onUpdateFailed")

    OnDestroy {
      val m = manager
      val l = listener
      if (m != null && l != null) m.unregisterListener(l)
      listener = null
    }

    AsyncFunction("getUpdateInfo") { promise: Promise ->
      val m = manager()
      if (m == null) {
        promise.resolve(mapOf("availability" to "unknown", "installStatus" to "unknown", "immediateAllowed" to false, "flexibleAllowed" to false))
        return@AsyncFunction
      }
      m.appUpdateInfo
        .addOnSuccessListener { info ->
          promise.resolve(
            mapOf(
              "availability" to availabilityName(info),
              "installStatus" to installStatusName(info),
              "immediateAllowed" to info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE),
              "flexibleAllowed" to info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE),
            ),
          )
        }
        .addOnFailureListener {
          promise.resolve(mapOf("availability" to "unknown", "installStatus" to "unknown", "immediateAllowed" to false, "flexibleAllowed" to false))
        }
    }

    AsyncFunction("startFlexible") { promise: Promise -> start(AppUpdateType.FLEXIBLE, promise) }

    AsyncFunction("startImmediate") { promise: Promise -> start(AppUpdateType.IMMEDIATE, promise) }

    AsyncFunction("completeUpdate") { promise: Promise ->
      val m = manager()
      if (m == null) {
        promise.reject("E_UPDATE", "Play updates are not available.", null)
        return@AsyncFunction
      }
      m.completeUpdate()
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { promise.reject("E_UPDATE", it.message ?: "Could not restart.", it) }
    }

    OnActivityResult { _: Activity, payload ->
      if (payload.requestCode != REQUEST_CODE) return@OnActivityResult
      val p = pending
      pending = null
      when (payload.resultCode) {
        Activity.RESULT_OK -> p?.resolve("accepted")
        Activity.RESULT_CANCELED -> p?.resolve("cancelled")
        else -> p?.resolve("failed")
      }
    }
  }
}
