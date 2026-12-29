/* /privacy (a link from outside) opens the in-app privacy page. */
import React from 'react'
import { Redirect } from 'expo-router'
export default function PrivacyScreen() { return <Redirect href="/policies/privacy" /> }
